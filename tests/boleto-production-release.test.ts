import assert from 'node:assert/strict'
import { test } from 'node:test'
import { getBoletoProductionRelease, needsBoletoProductionRelease } from '../lib/boleto-production-release'

const receivedAt = new Date('2026-12-15T13:00:00Z')
const payment = { amount: 100, paidAt: null, receiptAllocations: [] }
const legacyPaid = { ...payment, paidAt: receivedAt }
const direct = { amount: 100, receipt: { source: 'DIRECT', reversedAt: null } }
const advance = { amount: 100, receipt: { source: 'BOLETO_ADVANCE', reversedAt: null } }
const project = { paymentMethod: 'BOLETO', value: 200, payments: [legacyPaid, payment] }

test('keeps production blocked after the first payment, and releases after the last', () => {
  assert.equal(getBoletoProductionRelease(project)?.ready, false)
  assert.match(getBoletoProductionRelease(project)?.detail || '', /1 de 2 parcelas quitadas/)
  assert.equal(getBoletoProductionRelease({
    ...project, payments: [legacyPaid, { ...payment, receiptAllocations: [direct] }],
  })?.ready, true)
})

test('ignores anticipation, reversed payments, and partial customer payments', () => {
  const reversed = { ...direct, receipt: { ...direct.receipt, reversedAt: receivedAt } }
  for (const allocation of [advance, reversed, { ...direct, amount: 99.99 }]) {
    const release = getBoletoProductionRelease({
      ...project, payments: [legacyPaid, { ...legacyPaid, receiptAllocations: [allocation] }],
    })
    assert.equal(release?.ready, false)
  }
})

test('requires a complete schedule and preserves explicit holds on legacy projects', () => {
  assert.equal(getBoletoProductionRelease({ ...project, payments: [] })?.ready, false)
  assert.equal(getBoletoProductionRelease({ ...project, payments: [legacyPaid] })?.ready, false)
  assert.equal(getBoletoProductionRelease({ ...project, paymentMethod: 'PIX' }), null)
  assert.equal(getBoletoProductionRelease({
    ...project, paymentMethod: 'TO_DEFINE', productionBlockKind: 'AWAITING_BOLETO_PAYMENT',
  })?.ready, false)
})

test('requires quittance when advancing into manufacturing and keeps preparation available', () => {
  assert.equal(needsBoletoProductionRelease('PROJECT_APPROVED', 'SENDING_TO_PRODUCTION'), true)
  assert.equal(needsBoletoProductionRelease(null, 'PRODUCTION'), true)
  assert.equal(needsBoletoProductionRelease('PRODUCTION', 'COMPLETED'), true)
  assert.equal(needsBoletoProductionRelease('MEASUREMENT', 'DESIGN'), false)
  assert.equal(needsBoletoProductionRelease('PRODUCTION', 'DESIGN'), false)
  assert.equal(needsBoletoProductionRelease('PRODUCTION', 'PRODUCTION'), false)
})
