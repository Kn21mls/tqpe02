import assert from 'node:assert/strict';
import test from 'node:test';
import {probeCapabilities, publicOrigins, requireOperators} from '../internet/probe-capabilities.mjs';

const config = {socketURL: 'wss://example.test/socket', listingURL: '/rooms'};

test('read-only probe asks both browser origins about Operators and recognizes the legacy response', async () => {
  const requests = [];
  const answers = await probeCapabilities(config, async (url, opts) => {
    requests.push([url, opts]);
    const origin = opts.headers.Origin;
    const body = origin === publicOrigins[0] ? {operators: 1} : {rooms: []};
    return Response.json(body, {headers: {'Access-Control-Allow-Origin': origin}});
  });
  assert.deepEqual(answers, [{origin: publicOrigins[0], operators: true}, {origin: publicOrigins[1], operators: false}]);
  for (const [url, opts] of requests) {
    assert.equal(url.href, 'https://example.test/rooms?mode=operators&capabilities=1');
    assert.equal(opts.method, 'GET');
    assert.equal(opts.body, undefined);
    assert.equal(opts.redirect, 'error');
  }
  assert.throws(() => requireOperators(answers), /both public origins/);
  assert.doesNotThrow(() => requireOperators(publicOrigins.map(origin => ({origin, operators: true}))));
  assert.throws(() => requireOperators([answers[0], answers[0]]), /both public origins/);
});

test('strictly fails on wrong CORS, invalid capability shape or redirected listing origin', async () => {
  await assert.rejects(probeCapabilities(config, () => Response.json({operators: 1})), /CORS/);
  await assert.rejects(probeCapabilities(config, (_, {headers: {Origin}}) =>
    Response.json({operators: true}, {headers: {'Access-Control-Allow-Origin': Origin}})), /unrecognized/);
  await assert.rejects(probeCapabilities({...config, listingURL: 'https://other.test/rooms'},
    () => assert.fail('Must not contact a different origin')), /configured room origin/);
});
