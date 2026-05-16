#!/usr/bin/env node

/**
 * Analyze empty documents in LevelDB
 */

import { LeveldbPersistence } from 'y-leveldb'
import * as Y from 'yjs'
import path from 'path'

const oldDataPath = '../y-websocket-service/data'
const prefix = 'sp'

async function analyze() {
    try {
        console.log('Analyzing documents for empty ones...')
        
        const leveldb = new LeveldbPersistence(oldDataPath)
        const allDocNames = await leveldb.getAllDocNames()
        const filteredDocs = allDocNames.filter(name => name.startsWith(`${prefix}:`))
        
        console.log(`Total documents with prefix "${prefix}": ${filteredDocs.length}`)
        
        let emptyCount = 0
        let nonEmptyCount = 0
        let totalSize = 0
        
        for (const docName of filteredDocs) {
            const yDoc = await leveldb.getYDoc(docName)
            if (yDoc) {
                const docData = Y.encodeStateAsUpdate(yDoc)
                if (docData.length === 2) {
                    emptyCount++
                    console.log(`  🗑️  Empty (2 bytes): ${docName}`)
                } else {
                    nonEmptyCount++
                    totalSize += docData.length
                    console.log(`  📦 Non-empty (${docData.length} bytes): ${docName}`)
                }
            }
        }
        
        console.log('')
        console.log('Summary:')
        console.log(`  Empty documents: ${emptyCount}`)
        console.log(`  Non-empty documents: ${nonEmptyCount}`)
        console.log(`  Total documents: ${filteredDocs.length}`)
        console.log(`  Total data size: ${(totalSize / 1024).toFixed(2)} KB`)
        console.log(`  Average size: ${nonEmptyCount > 0 ? (totalSize / nonEmptyCount).toFixed(0) : 0} bytes`)
        
    } catch (error) {
        console.error('Analysis failed:', error)
        process.exit(1)
    }
}

analyze()