import { add } from './add.js'
import { subtract } from './subtract.js'
import { multiply } from './multiply.js'
import { divide } from './divide.js'

const firstNumber = 12
const secondNumber = 4

console.log(`ES modules calculator: ${firstNumber} and ${secondNumber}`)
console.log(`Addition:       ${firstNumber} + ${secondNumber} = ${add(firstNumber, secondNumber)}`)
console.log(`Subtraction:    ${firstNumber} - ${secondNumber} = ${subtract(firstNumber, secondNumber)}`)
console.log(`Multiplication: ${firstNumber} * ${secondNumber} = ${multiply(firstNumber, secondNumber)}`)
console.log(`Division:       ${firstNumber} / ${secondNumber} = ${divide(firstNumber, secondNumber)}`)
