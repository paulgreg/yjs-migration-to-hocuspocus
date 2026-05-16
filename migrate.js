#!/usr/bin/env node

/**
 * Direct migration script from y-websocket-service (LevelDB) to yjs-hocuspocus (SQLite)
 *
 * Usage: node migrate-direct.js <prefix> --old-data <path> --new-db <path> [--dry-run]
 * Example: node migrate-direct.js sp --old-data ../y-websocket-service/data --new-db ../yjs-hocuspocus/data/hocuspocus.db
 */

import { program } from "commander";
import { LeveldbPersistence } from "y-leveldb";
import * as Y from "yjs";
import path from "path";
import { fileURLToPath } from "url";
import fs from "fs";

const __dirname = path.dirname(fileURLToPath(import.meta.url));

program
  .name("yjs-migration-direct")
  .description("Direct Y.js document migration from LevelDB to SQLite")
  .argument("<prefix>", 'Document prefix to migrate (e.g., "sp")')
  .option("--dry-run", "List documents without migrating", false)
  .option("--old-data <path>", "Path to old y-websocket-service data directory (required)", undefined)
  .option("--new-db <path>", "Path to new yjs-hocuspocus SQLite database (required)", undefined)
  .parse();

const options = program.opts();
const prefix = program.args[0];

// Validate arguments
if (!prefix) {
  console.error("Error: prefix argument is required");
  program.help();
  process.exit(1);
}

if (!options.oldData) {
  console.error("Error: --old-data path is required");
  program.help();
  process.exit(1);
}

if (!options.newDb) {
  console.error("Error: --new-db path is required");
  program.help();
  process.exit(1);
}

// Check if paths exist
if (!fs.existsSync(options.oldData)) {
  console.error(`Error: LevelDB directory does not exist: ${options.oldData}`);
  process.exit(1);
}

if (!fs.existsSync(options.newDb)) {
  console.error(`Error: SQLite database does not exist: ${options.newDb}`);
  process.exit(1);
}

console.log("=== Y.js Migration: LevelDB → SQLite ===");
console.log(`Prefix: "${prefix}"`);
console.log(`Source LevelDB: ${options.oldData}`);
console.log(`Target SQLite: ${options.newDb}`);
console.log(`Mode: ${options.dryRun ? "DRY RUN (no changes)" : "MIGRATION"}`);
console.log("");

async function migrate() {
  try {
    // Initialize LevelDB
    console.log("🔍 Initializing LevelDB persistence...");
    const leveldb = new LeveldbPersistence(options.oldData);

    // Get all document names
    console.log("📋 Listing documents from LevelDB...");
    const allDocNames = await leveldb.getAllDocNames();

    // Filter by prefix
    const filteredDocs = allDocNames.filter((name) => name.startsWith(`${prefix}:`));

    console.log(`📊 Found ${filteredDocs.length} documents with prefix "${prefix}":`);
    if (filteredDocs.length === 0) {
      console.log("   (no documents found)");
    } else {
      filteredDocs.forEach((doc) => console.log(`   - ${doc}`));
    }
    console.log("");

    if (options.dryRun) {
      console.log("✅ Dry run complete. No documents were migrated.");
      return;
    }

    if (filteredDocs.length === 0) {
      console.log("✅ No documents to migrate.");
      return;
    }

    // Load better-sqlite3
    console.log("🔧 Loading SQLite module...");
    const sqliteModule = await import("better-sqlite3");
    const Database = sqliteModule.default || sqliteModule;

    // Open SQLite database
    console.log("📁 Opening SQLite database...");
    const db = new Database(options.newDb);

    // Verify database structure
    console.log("🔍 Verifying database structure...");
    try {
      const tableInfo = db.prepare("PRAGMA table_info(documents)").all();

      const requiredColumns = ["name", "data"];
      const missingColumns = requiredColumns.filter((col) => !tableInfo.some((info) => info.name === col));

      if (missingColumns.length > 0) {
        throw new Error(`Missing required columns: ${missingColumns.join(", ")}`);
      }

      console.log("✅ Database structure verified");
    } catch (error) {
      db.close();
      throw new Error(`Database structure verification failed: ${error.message}`);
    }
    console.log("");

    // Migrate documents
    console.log("🚀 Starting migration...");
    console.log("");

    let successCount = 0;
    let skipCount = 0;
    let errorCount = 0;

    for (const [index, docName] of filteredDocs.entries()) {
      try {
        console.log(`📄 [${index + 1}/${filteredDocs.length}] Migrating: ${docName}`);

        // Load from LevelDB
        const yDoc = await leveldb.getYDoc(docName);
        if (!yDoc) {
          console.warn(`   ⚠️  Document not found in LevelDB, skipping...`);
          skipCount++;
          continue;
        }

        // Get document data
        const docData = Y.encodeStateAsUpdate(yDoc);
        console.log(`   📦 Size: ${docData.length} bytes`);

        // Skip empty documents (2 bytes)
        if (docData.length === 2) {
          console.log(`   ⏭️  Skipping empty document`);
          skipCount++;
          continue;
        }

        // Check if document exists in SQLite
        const exists = db.prepare("SELECT 1 FROM documents WHERE name = ?").get(docName);

        if (exists) {
          console.log(`   🔄 Document already exists, updating...`);
          // Update existing document
          const result = db.prepare("UPDATE documents SET data = ? WHERE name = ?").run(docData, docName);

          if (result.changes === 0) {
            console.warn(`   ⚠️  Update failed (no changes made)`);
            errorCount++;
          } else {
            console.log(`   ✅ Successfully updated`);
            successCount++;
          }
        } else {
          console.log(`   ➕ Inserting new document...`);
          // Insert new document
          const result = db.prepare("INSERT INTO documents (name, data) VALUES (?, ?)").run(docName, docData);

          if (result.changes === 0) {
            console.warn(`   ⚠️  Insert failed (no changes made)`);
            errorCount++;
          } else {
            console.log(`   ✅ Successfully inserted`);
            successCount++;
          }
        }

        console.log("");
      } catch (error) {
        console.error(`   ❌ Migration failed: ${error.message}`);
        errorCount++;
        console.log("");
      }
    }

    // Close database
    db.close();

    // Summary
    console.log("📊 Migration Summary:");
    console.log(`   ✅ Success: ${successCount}`);
    console.log(`   ⚠️  Skipped: ${skipCount}`);
    console.log(`   ❌ Errors: ${errorCount}`);
    console.log(`   📄 Total: ${filteredDocs.length}`);

    if (errorCount > 0) {
      console.log("");
      console.log("⚠️  Migration completed with errors");
      process.exit(1);
    } else {
      console.log("");
      console.log("🎉 Migration completed successfully!");
    }
  } catch (error) {
    console.error("");
    console.error("💥 Migration failed:", error.message);
    process.exit(1);
  }
}

migrate();
