import assert from 'node:assert/strict'
import { test } from 'node:test'
import { installationForecastFromNote } from '../lib/installation-forecast'

test('preserves pending, alternate and monthly installation estimates already saved in projects', () => {
  const notes = [
    'Montagem pendente. Previsão de início em 28/12/2026, a confirmar. Se passar para janeiro, a alternativa é 07/01/2027, também a confirmar.',
    'Montagem em agendamento. Data a definir.',
    'Montagem prevista para dezembro de 2026. Dia a combinar.',
  ]
  for (const note of notes) assert.equal(installationForecastFromNote(note), note)
})

test('recognizes explicitly tagged estimates and leaves other project comments out of the production board', () => {
  assert.equal(installationForecastFromNote('previsão de montagem: Janeiro, dia a combinar.'), 'Janeiro, dia a combinar.')
  assert.equal(installationForecastFromNote('Previsão de montagem:'), null)
  assert.equal(installationForecastFromNote('Montagem confirmada para 07/01/2027.'), null)
  assert.equal(installationForecastFromNote('Pagamento em análise.'), null)
  assert.equal(installationForecastFromNote(null), null)
})
