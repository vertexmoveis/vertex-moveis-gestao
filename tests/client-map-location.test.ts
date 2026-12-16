import assert from 'node:assert/strict'
import { test } from 'node:test'
import { brazilianStateName, getClientMapAddress } from '../lib/client-map-location'

test('keeps a structured address and normalizes postal code and state', () => {
  assert.deepEqual(getClientMapAddress({
    street: 'Rua do Teste',
    number: '12A',
    zipCode: '01234-567',
    neighborhood: 'Vila Teste',
    city: 'Cotia',
    state: 'sp',
  }), {
    houseNumber: '12A', zipCode: '01234567', neighborhood: 'Vila Teste', city: 'Cotia', state: 'São Paulo',
  })
})

test('extracts only geographic evidence present in legacy addresses', () => {
  assert.deepEqual(getClientMapAddress({ address: 'Rua do Teste, 12 - Vila Teste, Cotia/SP - CEP 01234-567' }), {
    houseNumber: '12', zipCode: '01234567', neighborhood: 'Vila Teste', city: 'Cotia', state: 'São Paulo',
  })
  assert.deepEqual(getClientMapAddress({ address: '01234567' }), {
    houseNumber: '', zipCode: '01234567', neighborhood: '', city: '', state: '',
  })
  assert.deepEqual(getClientMapAddress({ address: 'Rua 7, Cotia, SP' }), {
    houseNumber: '', zipCode: '', neighborhood: '', city: 'Cotia', state: 'São Paulo',
  })
  assert.deepEqual(getClientMapAddress({ address: 'Rua do Teste, SP' }), {
    houseNumber: '', zipCode: '', neighborhood: '', city: '', state: 'São Paulo',
  })
  assert.deepEqual(getClientMapAddress({}), {
    houseNumber: '', zipCode: '', neighborhood: '', city: '', state: '',
  })
})

test('recognizes provider and cadastro state variants', () => {
  assert.equal(brazilianStateName('BR-SP'), 'São Paulo')
  assert.equal(brazilianStateName('Estado de São Paulo'), 'São Paulo')
  assert.equal(brazilianStateName('Parana'), 'Paraná')
  assert.equal(brazilianStateName('Brasil'), '')
})
