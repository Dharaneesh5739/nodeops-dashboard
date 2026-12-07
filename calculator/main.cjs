const add = require('./add.cjs')
const subtract = require('./subtract.cjs')
const multiply = require('./multiply.cjs')
const divide = require('./divide.cjs')

const firstNumber = 12
const secondNumber = 4

console.log(`CommonJS calculator: ${firstNumber} and ${secondNumber}`)
console.log(`Addition:       ${firstNumber} + ${secondNumber} = ${add(firstNumber, secondNumber)}`)
console.log(`Subtraction:    ${firstNumber} - ${secondNumber} = ${subtract(firstNumber, secondNumber)}`)
console.log(`Multiplication: ${firstNumber} * ${secondNumber} = ${multiply(firstNumber, secondNumber)}`)
console.log(`Division:       ${firstNumber} / ${secondNumber} = ${divide(firstNumber, secondNumber)}`)
