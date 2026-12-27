// Run with node --test _reader-geography/worker.test.mjs (Node 22.13+).
// Use the repository's SQLite schema in memory. No live database or network calls.
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {DatabaseSync} from 'node:sqlite';
import test from 'node:test';
import worker from './worker.mjs';

const origin = 'https://example.org';
const read = path => readFileSync(new URL(path, import.meta.url), 'utf8');

function fixture(t) {
  const db = new DatabaseSync(':memory:');
  t.after(() => db.close());
  db.exec(read('./schema.sql'));
  const env = {
    SITE_ORIGIN: origin,
    VISITS: {
      prepare(sql) {
        const stmt = db.prepare(sql);
        let bindings = {};
        return {
          bind(...values) {
            bindings = Object.fromEntries(values.map((value, i) => [i + 1, value]));
            return this;
          },
          run() { return stmt.run(bindings); },
          all() { return {results: stmt.all(bindings)}; },
          query: sql.trim().startsWith('SELECT')
        };
      },
      batch(statements) {
        return statements.map(stmt => stmt.query ? stmt.all() : stmt.run());
      }
    }
  };

  const post = (country, regionCode, headers = {}, extra = {}) => {
    const request = new Request(origin + '/view', {method: 'POST', headers: {Origin: origin, ...headers}});
    request.cf = {country, regionCode, ...extra};
    return worker.fetch(request, env);
  };
  const summary = async (regional = true) => {
    const url = origin + '/countries' + (regional ? '?regions=1' : '');
    const response = await worker.fetch(new Request(url), env);
    assert.equal(response.status, 200);
    return response.json();
  };
  return {post, summary};
}

test('regional counts remain a subset of country totals', async t => {
  const {post, summary} = fixture(t);
  await post('CN');
  await post('CN', 'AH');
  await post('CN', 'AH');
  await post('US', 'CA');
  await post('CA', 'ON');
  await post('DE', 'BY');

  const {countries, regions} = await summary();
  assert.deepEqual(countries, await summary(false));
  assert.deepEqual(countries.map(c => [c.country, c.views]), [
    ['CN', 3], ['CA', 1], ['DE', 1], ['US', 1]
  ]);
  assert.deepEqual(regions, [
    {country: 'CA', region: 'ON', views: 1},
    {country: 'CN', region: 'AH', views: 2},
    {country: 'US', region: 'CA', views: 1}
  ]);
});

test('every available regional boundary matches a supported summary code', async t => {
  const {post, summary} = fixture(t);
  const map = JSON.parse(read('../assets/data/reader-regions.json'));
  for (const code of Object.keys(map)) await post(...code.split('-'));
  const {regions, countries} = await summary();
  assert.deepEqual(regions.map(r => r.country + '-' + r.region).sort(), Object.keys(map).sort());
  assert.deepEqual(Object.fromEntries(countries.map(r => [r.country, r.views])), {CN: 31, US: 51, CA: 13});
});

test('opt-outs, bots, unknown countries and foreign origins do not count', async t => {
  const {post, summary} = fixture(t);
  await post('CN', 'SH', {DNT: '1'});
  await post('US', 'NY', {'Sec-GPC': '1'});
  await post('CA', 'QC', {}, {botManagement: {verifiedBot: true}});
  await post('XX');
  await post(undefined);
  assert.equal((await post('US', 'CA', {Origin: 'https://other.example'})).status, 403);
  assert.deepEqual(await summary(), {countries: [], regions: []});
});
