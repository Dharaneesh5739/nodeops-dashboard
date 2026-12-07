const { EventEmitter } = require('node:events')

class OrderProcessor extends EventEmitter {
  constructor() {
    super()
    this.orders = new Map()
    this.nextOrderId = 1
  }

  createOrder({ customerName, items, total }) {
    if (typeof customerName !== 'string' || customerName.trim() === '') {
      throw new TypeError('Customer name must be a non-empty string')
    }
    if (
      !Array.isArray(items) ||
      items.length === 0 ||
      items.some((item) => !item || typeof item !== 'object' || Array.isArray(item))
    ) {
      throw new TypeError('Order items must be a non-empty array of objects')
    }
    if (typeof total !== 'number' || !Number.isFinite(total) || total <= 0) {
      throw new TypeError('Order total must be a positive number')
    }

    const order = {
      id: this.nextOrderId,
      customerName: customerName.trim(),
      items: items.map((item) => ({ ...item })),
      total,
      status: 'created',
    }
    this.nextOrderId += 1
    this.orders.set(order.id, order)
    this.emit('orderCreated', this.copyOrder(order))
    return this.copyOrder(order)
  }

  confirmPayment(orderId) {
    const order = this.getOrder(orderId)
    if (order.status !== 'created') {
      throw new Error(`Cannot confirm payment for an order with status "${order.status}"`)
    }

    order.status = 'paid'
    this.emit('paymentConfirmed', this.copyOrder(order))
    return this.copyOrder(order)
  }

  completeOrder(orderId) {
    const order = this.getOrder(orderId)
    if (order.status !== 'paid') {
      throw new Error('Order must be paid before it can be completed')
    }

    order.status = 'completed'
    this.emit('orderCompleted', this.copyOrder(order))
    return this.copyOrder(order)
  }

  getOrder(orderId) {
    if (!Number.isInteger(orderId) || orderId < 1) {
      throw new TypeError('Order ID must be a positive integer')
    }

    const order = this.orders.get(orderId)
    if (!order) throw new Error(`Order ${orderId} was not found`)
    return order
  }

  copyOrder(order) {
    return { ...order, items: order.items.map((item) => ({ ...item })) }
  }
}

module.exports = { OrderProcessor }
