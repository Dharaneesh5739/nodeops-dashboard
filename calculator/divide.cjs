function divide(firstNumber, secondNumber) {
  if (secondNumber === 0) {
    throw new RangeError('Cannot divide by zero')
  }

  return firstNumber / secondNumber
}

module.exports = divide
