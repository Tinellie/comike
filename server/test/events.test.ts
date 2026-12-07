import assert from 'node:assert/strict'
import { test } from 'node:test'
import { buildEventRecord, formatEditionCode, generateEventId } from '../src/events/id.js'
import { RECENT_EVENTS } from '../src/events/seedData.js'

test('generateEventId follows Comic Market special case and general naming rules', () => {
  assert.equal(generateEventId({ seriesCode: 'c', editionCode: '109' }), 'c109')
  assert.equal(generateEventId({ seriesCode: 'c1', editionCode: '27' }), 'c1-27')
  assert.equal(generateEventId({ seriesCode: 'sc', editionCode: formatEditionCode({ kind: 'season', year: 2026, season: 'sp' }) }), 'sc-2026sp')
  assert.equal(generateEventId({ seriesCode: 'cmt', editionCode: '155' }), 'cmt-155')
  assert.equal(generateEventId({ seriesCode: 'cmt', branchCode: 'osa', editionCode: '76' }), 'cmt-osa-76')
  assert.equal(generateEventId({ seriesCode: 'cc', branchCode: 'super', editionCode: '2026' }), 'cc-super-2026')
  assert.equal(generateEventId({ seriesCode: 'only', branchCode: 'ba', editionCode: formatEditionCode({ kind: 'date', year: 2026, month: 5 }) }), 'only-ba-202605')
  assert.equal(generateEventId({ seriesCode: 'only', branchCode: 'ba', editionCode: formatEditionCode({ kind: 'date', year: 2026, month: 5, day: 3 }) }), 'only-ba-20260503')

  assert.throws(() => generateEventId({ seriesCode: 'c', branchCode: 'osa', editionCode: '109' }))
  assert.throws(() => generateEventId({ seriesCode: 'c', editionCode: '2026sp' }))
  assert.throws(() => generateEventId({ seriesCode: 'x', editionCode: '1' }))
  assert.throws(() => generateEventId({ seriesCode: 'c1', editionCode: '027' }))
  assert.throws(() => buildEventRecord({
    seriesCode: 'c', editionCode: '109', name: 'C109', shortName: 'C109',
    startDate: '2026-12-31', endDate: '2026-12-29',
  }))
})

test('5-year seed dataset has unique valid IDs and consistent date ranges', () => {
  const ids = new Set(RECENT_EVENTS.map(event => event.id))
  assert.equal(ids.size, RECENT_EVENTS.length)
  assert.equal(RECENT_EVENTS.length, 56)
  for (const event of RECENT_EVENTS) {
    assert.ok(event.end_date >= event.start_date, `invalid range for ${event.id}`)
    assert.equal(event.id, generateEventId({
      seriesCode: event.series_code,
      branchCode: event.branch_code,
      editionCode: event.edition_code,
    }))
  }
  const c109 = RECENT_EVENTS.find(event => event.id === 'c109')
  assert.equal(c109?.catalog_prefix, '240')
})
