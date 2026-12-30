// Who sees which generated proposals: admins all; a Section Manager their own + the ones of the account managers whose Section Manager
// they are (the Phase 2 #4 link). Account Managers only generate: no Generated Proposals list and no status updates, but the proposal
// they have just generated stays theirs to edit and download. Runs the real routes against a temporary data folder.
//   node test/proposalAccess.test.js
const fs = require('fs');
const os = require('os');
const path = require('path');
const assert = require('assert');
const http = require('http');

const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'proposal-access-test-'));
process.env.DATA_DIR = path.join(tmp, 'data');
process.env.UPLOADS_DIR = path.join(tmp, 'uploads');
process.env.PROPOSAL_REFS_FILE = path.join(tmp, 'refs.jsonl');
fs.mkdirSync(process.env.DATA_DIR, { recursive: true });

const axios = require('axios');
const express = require('express');
const userService = require('../services/userService');
const storage = require('../services/proposalStorageService');

let passed = 0;
const ok = (name, fn) => Promise.resolve().then(fn).then(() => { passed += 1; console.log(`  ok  ${name}`); }).catch(e => { console.error(`FAIL  ${name}\n      ${e.message}`); process.exitCode = 1; });

(async () => {
  const invite = (email, extra) => userService.inviteUser({ email, name: email.split('@')[0], section: 'SME', ...extra }).user;
  invite('am1@slt.com.lk', { subSection: 'CPN' });
  invite('am2@slt.com.lk', { subSection: 'CPN' });
  invite('am3@slt.com.lk', { subSection: 'EP' });
  invite('sm.cpn@slt.com.lk', { subSection: 'CPN', designation: 'Section Manager' });
  const smEp = invite('sm.ep@slt.com.lk', { subSection: 'EP', designation: 'Section Manager' });
  const mob = invite('mob@mobitel.lk', { company: 'Mobitel', section: 'Mobitel SME' });

  const save = (email, refNo, proposalType = 'product') => storage.saveProposal({ refNo, companyName: refNo, fields: {}, user: { email, name: email }, proposalType });
  const p = {
    am1: save('am1@slt.com.lk', 'P-AM1'),
    am2: save('am2@slt.com.lk', 'P-AM2', 'solution'),
    am3: save('am3@slt.com.lk', 'P-AM3', 'productSolution'),
    smCpn: save('sm.cpn@slt.com.lk', 'P-SMCPN'),
    mob: save('mob@mobitel.lk', 'P-MOB'),
    admin: save('dineshpi@slt.com.lk', 'P-ADMIN'),
    gone: save('left.the.company@slt.com.lk', 'P-GONE'),
  };

  const app = express();
  app.use(express.json());
  app.use('/api/proposals', require('../routes/proposals'));
  const server = await new Promise(resolve => { const s = http.createServer(app).listen(0, () => resolve(s)); });
  const base = `http://127.0.0.1:${server.address().port}/api/proposals`;
  const as = email => ({ headers: email ? { 'x-user-email': email } : {}, validateStatus: () => true });
  const listOf = async email => { const r = await axios.get(`${base}/saved`, as(email)); assert.strictEqual(r.status, 200); return r.data.proposals.map(x => x.refNo).sort(); };

  await ok('admin: every proposal', async () => {
    assert.deepStrictEqual(await listOf('dineshpi@slt.com.lk'), Object.values(p).map(x => x.refNo).sort());
  });
  await ok('account manager: only the proposals they generated', async () => {
    assert.deepStrictEqual(await listOf('am1@slt.com.lk'), ['P-AM1']);
    assert.deepStrictEqual(await listOf('mob@mobitel.lk'), ['P-MOB']);
  });
  await ok('account manager: updates the status of their own proposal, not anyone else\'s', async () => {
    const r = await axios.post(`${base}/${p.am1.id}/status`, { status: 'Sent' }, as('am1@slt.com.lk'));
    assert.notStrictEqual(r.status, 403, JSON.stringify(r.data));
    assert.strictEqual((await axios.post(`${base}/${p.am2.id}/status`, { status: 'Sent' }, as('am1@slt.com.lk'))).status, 403);
    assert.strictEqual((await axios.post(`${base}/${p.am2.id}/history/x/documents/po`, {}, as('am1@slt.com.lk'))).status, 403);
    assert.strictEqual(storage.getProposalById(p.am2.id).status, p.am2.status, 'the other proposal is unchanged');
  });
  await ok("Section Manager: may update the status of their team's proposals", async () => {
    const r = await axios.post(`${base}/${p.am1.id}/status`, { status: 'Sent' }, as('sm.cpn@slt.com.lk'));
    assert.notStrictEqual(r.status, 403, JSON.stringify(r.data));
    assert.strictEqual((await axios.post(`${base}/${p.am3.id}/status`, { status: 'Sent' }, as('sm.cpn@slt.com.lk'))).status, 403, 'not their team');
  });
  await ok('Section Manager: their own + their account managers\' (automatic, same section / sub-section)', async () => {
    assert.deepStrictEqual(await listOf('sm.cpn@slt.com.lk'), ['P-AM1', 'P-AM2', 'P-SMCPN']);
    assert.deepStrictEqual(await listOf('sm.ep@slt.com.lk'), ['P-AM3']);
  });
  await ok('the manager an admin picks decides it (a Mobitel user with no sub-section)', async () => {
    userService.setManager(mob.id, smEp.id);
    assert.deepStrictEqual(await listOf('sm.ep@slt.com.lk'), ['P-AM3', 'P-MOB']);
    assert.deepStrictEqual(await listOf('sm.cpn@slt.com.lk'), ['P-AM1', 'P-AM2', 'P-SMCPN'], 'the other manager does not get it');
  });
  await ok('Analytics and the report count only the proposals the caller may see', async () => {
    const generated = async email => { const r = await axios.get(`${base}/stats`, as(email)); assert.strictEqual(r.status, 200, JSON.stringify(r.data)); return r.data.totals.generated; };
    const preparedBy = async email => { const r = await axios.get(`${base}/report`, as(email)); assert.strictEqual(r.status, 200, JSON.stringify(r.data)); return r.data.rows.map(x => x.preparedBy).sort(); };
    assert.strictEqual(await generated('dineshpi@slt.com.lk'), Object.keys(p).length, 'admin: all');
    assert.strictEqual(await generated('am1@slt.com.lk'), 1, 'account manager: only theirs');
    assert.strictEqual(await generated('sm.ep@slt.com.lk'), 2, 'Section Manager: their team (EP account manager + the Mobitel user an admin gave them)');
    assert.strictEqual(await generated('sm.cpn@slt.com.lk'), 3, 'Section Manager: own + their account managers');
    assert.deepStrictEqual(await preparedBy('am1@slt.com.lk'), ['am1@slt.com.lk']);
    assert.deepStrictEqual(await preparedBy('sm.cpn@slt.com.lk'), ['am1@slt.com.lk', 'am2@slt.com.lk', 'sm.cpn@slt.com.lk']);
    assert.strictEqual((await preparedBy('dineshpi@slt.com.lk')).length, Object.keys(p).length);
    assert.strictEqual((await axios.get(`${base}/stats`, as(''))).status, 401);
    assert.strictEqual((await axios.get(`${base}/report`, as('stranger@x.com'))).status, 403);
  });
  await ok('no email or an unknown user: no list', async () => {
    assert.strictEqual((await axios.get(`${base}/saved`, as(''))).status, 401);
    assert.strictEqual((await axios.get(`${base}/saved`, as('stranger@x.com'))).status, 403);
  });
  await ok('opening another person\'s proposal by its id is refused (all three types)', async () => {
    assert.strictEqual((await axios.get(`${base}/${p.am1.id}/history`, as('am2@slt.com.lk'))).status, 403);
    assert.strictEqual((await axios.get(`${base}/${p.am1.id}/history`, as('am1@slt.com.lk'))).status, 200);
    assert.strictEqual((await axios.get(`${base}/${p.am1.id}/history`, as('sm.cpn@slt.com.lk'))).status, 200, 'their Section Manager');
    assert.strictEqual((await axios.get(`${base}/solution/${p.am2.id}`, as('am1@slt.com.lk'))).status, 403);
    assert.strictEqual((await axios.get(`${base}/product-solution/${p.am3.id}`, as('sm.cpn@slt.com.lk'))).status, 403);
    assert.notStrictEqual((await axios.get(`${base}/product-solution/${p.am3.id}`, as('sm.ep@slt.com.lk'))).status, 403);
    assert.strictEqual((await axios.post(`${base}/product-solution/export`, { id: p.am3.id, fields: {} }, as('am1@slt.com.lk'))).status, 403);
  });
  await ok('a Section Manager deletes only what they can see', async () => {
    assert.strictEqual((await axios.delete(`${base}/saved/${p.am3.id}`, as('sm.cpn@slt.com.lk'))).status, 403);
    assert.ok(storage.getProposalById(p.am3.id), 'still there');
    assert.strictEqual((await axios.delete(`${base}/saved/${p.am1.id}`, as('sm.cpn@slt.com.lk'))).status, 200);
  });

  // ---- Extra access (view only): an admin lets one user also see another sub-section's proposals, e.g. to cover for someone ----
  const made = (email, refNo, type = 'product') => storage.saveProposal({ refNo, companyName: refNo, fields: {}, user: { email, name: email }, proposalType: type });
  invite('am.wps@slt.com.lk', { subSection: 'WPS' });
  invite('am.wpe@slt.com.lk', { subSection: 'WPE' });
  const smWpe = invite('sm.wpe@slt.com.lk', { subSection: 'WPE', designation: 'Section Manager' });
  const amCover = invite('am.cover@slt.com.lk', { subSection: 'WPE' });
  const w = {
    wps: made('am.wps@slt.com.lk', 'SLTM-SME-WPS-11111111'),
    wpsSol: made('am.wps@slt.com.lk', 'SLTM-SME-WPS-SP22222222', 'solution'),
    wpsPs: made('am.wps@slt.com.lk', 'SLTM-SME-WPS-33333333', 'productSolution'),
    old: made('left.the.company@slt.com.lk', 'SLTM-REBM-WPS-44444444'), // made before REBM was renamed, owner gone
    bare: made('am.wps@slt.com.lk', 'SLTM-'), // no section in the reference: the owner's section counts
    wpe: made('am.wpe@slt.com.lk', 'SLTM-SME-WPE-55555555'),
    other: made('am1@slt.com.lk', 'SLTM-GOVERNMENT-WPS-66666666'), // same sub-section name, another section
  };
  const wpsRefs = [w.wps, w.wpsSol, w.wpsPs, w.old, w.bare].map(x => x.refNo).sort();
  const before = await listOf('sm.wpe@slt.com.lk');

  await ok('no extra access: a manager does not see the other sub-section', async () => {
    assert.deepStrictEqual(before, [w.wpe.refNo]);
  });
  await ok('extra access shows that sub-section as well, and nothing else', async () => {
    userService.setExtraAccess(smWpe.id, [{ section: 'SME', subSection: 'wps' }]);
    assert.deepStrictEqual(await listOf('sm.wpe@slt.com.lk'), [...before, ...wpsRefs].sort());
  });
  await ok('extra access works for an account manager too', async () => {
    userService.setExtraAccess(amCover.id, [{ section: 'SME', subSection: 'WPS' }]);
    assert.deepStrictEqual(await listOf('am.cover@slt.com.lk'), wpsRefs);
  });
  await ok('the list marks what is view only', async () => {
    const r = await axios.get(`${base}/saved`, as('sm.wpe@slt.com.lk'));
    const flags = Object.fromEntries(r.data.proposals.map(x => [x.refNo, !!x.viewOnly]));
    assert.strictEqual(flags[w.wpe.refNo], false, 'own team');
    assert.strictEqual(flags[w.wps.refNo], true, 'covered');
    const admin = await axios.get(`${base}/saved`, as('dineshpi@slt.com.lk'));
    assert.ok(admin.data.proposals.every(x => !x.viewOnly));
  });
  await ok('extra access can open the proposal (all three types) and is told it is view only', async () => {
    const sm = as('sm.wpe@slt.com.lk');
    assert.strictEqual((await axios.get(`${base}/${w.wps.id}/history`, sm)).status, 200);
    assert.notStrictEqual((await axios.get(`${base}/solution/${w.wpsSol.id}`, sm)).status, 403);
    assert.notStrictEqual((await axios.get(`${base}/product-solution/${w.wpsPs.id}`, sm)).status, 403);
  });
  await ok('extra access changes nothing: status, documents, edit, regenerate, delete are all refused', async () => {
    const sm = as('sm.wpe@slt.com.lk');
    const snapshot = JSON.stringify([w.wps, w.wpsSol, w.wpsPs].map(x => storage.getProposalById(x.id)));
    const tries = {
      status: await axios.post(`${base}/${w.wps.id}/status`, { status: 'Sent' }, sm),
      documents: await axios.post(`${base}/${w.wps.id}/history/x/documents/po`, {}, sm),
      fields: await axios.put(`${base}/${w.wps.id}/fields`, { fields: { companyName: 'x' } }, sm),
      solutionSave: await axios.put(`${base}/solution/${w.wpsSol.id}/fields`, { fields: {} }, sm),
      solutionRegenerate: await axios.post(`${base}/solution/${w.wpsSol.id}/regenerate`, {}, sm),
      psSave: await axios.put(`${base}/product-solution/${w.wpsPs.id}/fields`, { fields: {} }, sm),
      psRegenerate: await axios.post(`${base}/product-solution/${w.wpsPs.id}/regenerate`, {}, sm),
      delete: await axios.delete(`${base}/saved/${w.wps.id}`, sm),
    };
    Object.entries(tries).forEach(([name, r]) => assert.strictEqual(r.status, 403, `${name}: ${r.status} ${JSON.stringify(r.data)}`));
    assert.strictEqual(JSON.stringify([w.wps, w.wpsSol, w.wpsPs].map(x => storage.getProposalById(x.id))), snapshot, 'unchanged');
  });
  await ok('Analytics and the report include the covered proposals', async () => {
    const r = await axios.get(`${base}/stats`, as('am.cover@slt.com.lk'));
    assert.strictEqual(r.data.totals.generated, wpsRefs.length);
  });
  await ok('removing the extra access takes it away again', async () => {
    userService.setExtraAccess(smWpe.id, []);
    assert.deepStrictEqual(await listOf('sm.wpe@slt.com.lk'), before);
    assert.strictEqual((await axios.get(`${base}/${w.wps.id}/history`, as('sm.wpe@slt.com.lk'))).status, 403);
  });
  await ok('extra access is validated and duplicates are dropped', async () => {
    assert.throws(() => userService.setExtraAccess(smWpe.id, [{ section: 'Nope', subSection: 'WPS' }]), /section/i);
    assert.throws(() => userService.setExtraAccess(smWpe.id, [{ section: 'SME', subSection: '' }]), /sub-section/i);
    assert.throws(() => userService.setExtraAccess('missing', []), /not found/i);
    const u = userService.setExtraAccess(smWpe.id, [{ section: 'SME', subSection: 'WPS' }, { section: 'SME', subSection: 'wps ' }]);
    assert.deepStrictEqual(u.extraAccess, [{ section: 'SME', subSection: 'WPS' }]);
  });

  server.close();
  console.log(`\n${passed} passed`);
  setTimeout(() => process.exit(process.exitCode || 0), 200);
})().catch(e => { console.error(e); process.exit(1); });
