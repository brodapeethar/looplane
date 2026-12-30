import { payload } from '../shared/session.ts'
import { writeFile } from 'node:fs/promises'
import { sample } from '../shared/batch.ts'
import { settle } from './settle.js'

const zero = process.argv.includes('--zero')
const input = await payload(zero ? sample.slice(0, 4) : sample)
const result = await settle(input, console.log)
const path = new URL(zero ? './zero.json' : './example.json', import.meta.url)
await writeFile(path, JSON.stringify({ ...result, input }, null, 2) + '\n')
console.log(result)
