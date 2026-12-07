const { OrderProcessor } = require('./order-processor.cjs')

const orderProcessor = new OrderProcessor()

orderProcessor.on('orderCreated', (order) => {
  console.log(`Order created: #${order.id} for ${order.customerName}`)
})
orderProcessor.on('paymentConfirmed', (order) => {
  console.log(`Payment confirmed: order #${order.id} ($${order.total.toFixed(2)})`)
})
orderProcessor.on('orderCompleted', (order) => {
  console.log(`Order completed: #${order.id}`)
})

const order = orderProcessor.createOrder({
  customerName: 'Maya Singh',
  items: [
    { name: 'Notebook', quantity: 2 },
    { name: 'Pen', quantity: 3 },
  ],
  total: 18.5,
})

orderProcessor.confirmPayment(order.id)
const completedOrder = orderProcessor.completeOrder(order.id)

console.log('\nFinal order:')
console.log(JSON.stringify(completedOrder, null, 2))
