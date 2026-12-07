import { resolve } from 'node:path'
import { pathToFileURL } from 'node:url'

function greet(name, writeLine) {
  const message = `Hello, ${name}!`
  writeLine(`greet() created message = "${message}"`)
  return message
}

function doubleValues(values, multiplier, writeLine) {
  const doubled = []

  for (let index = 0; index < values.length; index += 1) {
    const result = values[index] * multiplier
    doubled.push(result)
    writeLine(`doubleValues() loop ${index}: ${values[index]} × ${multiplier} = ${result}`)
  }

  return doubled
}

function sumValues(values, writeLine) {
  let total = 0

  for (const value of values) {
    total += value
    writeLine(`sumValues() adds ${value}; total = ${total}`)
  }

  return total
}

export function runV8ExecutionDemo() {
  const lines = []
  const writeLine = (line) => lines.push(line)
  const values = [3, 5, 7]
  const multiplier = 2

  writeLine('1. Start at the first top-level statement.')
  const greeting = greet('V8', writeLine)
  writeLine(`2. Back in the caller: greeting = "${greeting}"`)

  const doubled = doubleValues(values, multiplier, writeLine)
  writeLine(`3. The loop returned doubled = [${doubled.join(', ')}]`)

  const total = sumValues(doubled, writeLine)
  const average = total / doubled.length
  writeLine(`4. Final result: total = ${total}, average = ${average}`)
  writeLine('5. The program reaches the end.')

  return lines
}

if (process.argv[1] && import.meta.url === pathToFileURL(resolve(process.argv[1])).href) {
  console.log('V8 execution walkthrough')
  for (const line of runV8ExecutionDemo()) {
    console.log(line)
  }
}
