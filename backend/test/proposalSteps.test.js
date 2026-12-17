process.env.PROPOSAL_UPDATE_CONTENTS = '0'; // tests do not start Word to rebuild the contents
// Version history steps: labels, per-step document reference and content, the status cascade (422) and the view-only guard: only a
// Draft or a Revised proposal can be edited (Phase 2 #15), every other status answers 409. Runs the real routes in-process against a temporary data folder (never the real data); the PDF converter is
// replaced by a stub.
//   node test/proposalSteps.test.js
const fs = require('fs');
const os = require('os');
const path = require('path');
const assert = require('assert');
const http = require('http');

const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'proposal-steps-test-'));
process.env.DATA_DIR = path.join(tmp, 'data');
process.env.UPLOADS_DIR = path.join(tmp, 'uploads');
process.env.PROPOSAL_REFS_FILE = path.join(tmp, 'refs.jsonl');
fs.mkdirSync(process.env.DATA_DIR, { recursive: true });

require('../services/pdfService').docxToPdf = async () => Buffer.from('%PDF-1.4 stub');

const express = require('express');
const axios = require('axios');
const PizZip = require('pizzip');
const userService = require('../services/userService');
const tmplSvc = require('../services/solutionTemplateService');
const storage = require('../services/proposalStorageService');
const docs = require('../services/proposalDocsService');
const { build } = require('./solutionTestTemplate');

let passed = 0;
const ok = (name, fn) => Promise.resolve().then(fn).then(() => { passed += 1; console.log(`  ok  ${name}`); }).catch(e => { console.error(`FAIL  ${name}\n      ${e.message}`); process.exitCode = 1; });

const EMAIL = 'steps-tester@example.com';
const headers = { 'x-user-email': EMAIL };
const wordText = buf => new PizZip(buf).file('word/document.xml').asText().replace(/<[^>]+>/g, '');

(async () => {
  userService.inviteUser({ email: EMAIL, name: 'Steps Tester', section: 'SME', subSection: 'WPE', designation: 'Section Manager' }); // a Section Manager: status updates are for Section Managers and admins
  const template = tmplSvc.uploadAndActivate({ buffer: build(), filename: 'steps_template.docx', uploadedBy: 'tester' }).template;

  const app = express();
  app.use(express.json({ limit: '10mb' }));
  app.use('/api/proposals', require('../routes/proposals'));
  const server = await new Promise(r => { const s = http.createServer(app).listen(0, () => r(s)); });
  const base = `http://127.0.0.1:${server.address().port}/api/proposals`;
  const call = (method, url, data, params) => axios({ method, url: base + url, data, params, headers, validateStatus: () => true, ...(method === 'get' && params && params.format ? { responseType: 'arraybuffer' } : {}) });
  const download = (id, format, step) => call('get', `/${id}/download`, undefined, { format, ...(step ? { step } : {}) });
  const nameOf = r => /filename="([^"]+)"/.exec(r.headers['content-disposition'])[1];
  const history = async id => (await call('get', `/${id}/history`)).data.history;
  const setStatus = (id, status, extra = {}) => call('post', `/${id}/status`, { status, ...extra });
  const complete = id => { const f = new FormData(); f.append('status', 'Completed'); f.append('uat', new Blob(['%PDF-1.4 uat'], { type: 'application/pdf' }), 'uat.pdf'); return call('post', `/${id}/status`, f); }; // Completed with its UAT attached
  const edit = (id, fields) => call('put', `/solution/${id}/fields`, { fields, companyName: 'Acme Ltd' });
  const make = (refNo, extra = {}) => storage.saveProposal({
    refNo, companyName: 'Acme Ltd', proposalType: 'solution', templateId: template.id, templateVersion: template.version,
    fields: { customer_name: 'Original Customer', ref_no: refNo, boq_rows: [{ item_description: 'Smart board', qty: '1' }] }, user: { email: EMAIL, name: 'Steps Tester' },
    solution: { sheetName: 'S1', sourceName: 'q.xlsx' }, ...extra,
  });

  console.log('Labels and document references (unit)');
  const ev = (i, status, v) => ({ id: `e${i}`, status, versionNumber: v, createdAt: `2026-01-0${i}T00:00:00Z`, sequence: i });
  await ok('boxes: Draft + Sent = Original; Revised starts V1 and Revised & Sent stays in it; a 2nd Revised is V2; no label for Confirmed / Completed', () => {
    const steps = docs.buildSteps([ev(1, 'Draft', 1), ev(2, 'Sent', 1), ev(3, 'Revised', 2), ev(4, 'Revised & Sent', 2), ev(5, 'Revised', 3), ev(6, 'Revised & Sent', 3), ev(7, 'Confirmed', 3), ev(8, 'Completed', 3)]);
    assert.deepStrictEqual(steps.map(s => s.label), ['Original', 'V1', 'V2', '', '']);
    assert.deepStrictEqual(steps.map(s => s.event.status), ['Sent', 'Revised & Sent', 'Revised & Sent', 'Confirmed', 'Completed']);
    assert.deepStrictEqual(steps.map(s => s.events.length), [2, 2, 2, 1, 1]);
    assert.strictEqual(steps[3].versionNumber, 3, 'Confirmed shows the content of the last numbered box');
    assert.strictEqual(docs.stepRef('SLTM-SME-WPE-48213', steps[2]), 'SLTM-SME-WPE-48213-V2');
    assert.strictEqual(docs.stepRef('SLTM-', steps[2]), 'SLTM-V2');
    assert.strictEqual(docs.stepRef('SLTM-SME-WPE-', steps[2]), 'SLTM-SME-WPE-V2');
    assert.strictEqual(docs.stepRef('SLTM-SME-WPE-48213', steps[3]), 'SLTM-SME-WPE-48213-V2', 'Confirmed keeps the last V number (Phase 2 v3)');
    assert.strictEqual(docs.stepRef('SLTM-SME-WPE-48213', steps[4]), 'SLTM-SME-WPE-48213-V2', 'Completed keeps the last V number');
    // straight from the Original: Confirmed / Completed print the base
    const direct = docs.buildSteps([ev(1, 'Draft', 1), ev(2, 'Sent', 1), ev(3, 'Confirmed', 1), ev(4, 'Completed', 1)]);
    assert.deepStrictEqual(direct.map(s => docs.stepRef('SLTM-SME-WPE-48213', s)), ['SLTM-SME-WPE-48213', 'SLTM-SME-WPE-48213', 'SLTM-SME-WPE-48213']);
    // Rejected after V1 keeps the base
    const rejected = docs.buildSteps([ev(1, 'Draft', 1), ev(2, 'Sent', 1), ev(3, 'Revised', 2), ev(4, 'Rejected', 2)]);
    assert.strictEqual(docs.stepRef('SLTM-SME-WPE-48213', rejected[2]), 'SLTM-SME-WPE-48213');
    assert.strictEqual(docs.stepRef('SLTM-SME-WPE-48213', steps[0]), 'SLTM-SME-WPE-48213');
    // Sent → Confirmed → Completed: a new box each; Sent → Revised: V1
    assert.deepStrictEqual(docs.buildSteps([ev(1, 'Draft', 1), ev(2, 'Sent', 1), ev(3, 'Revised', 2)]).map(s => s.label), ['Original', 'V1']);
    // a history that does not follow the flow is labelled by position, skipping Confirmed / Completed
    const odd = docs.buildSteps([ev(1, 'Draft', 1), ev(2, 'Confirmed', 1), ev(3, 'Sent', 1), ev(4, 'Revised', 2)]);
    assert.deepStrictEqual(odd.map(s => s.label), ['Original', '', 'V1', 'V2']);
  });
  await ok('Rejected: from Draft it ends in the same box, from any other status in a new box', () => {
    const fromDraft = docs.buildSteps([ev(1, 'Draft', 1), ev(2, 'Rejected', 1)]);
    assert.deepStrictEqual(fromDraft.map(s => [s.label, s.event.status]), [['Original', 'Rejected']]);
    const fromSent = docs.buildSteps([ev(1, 'Draft', 1), ev(2, 'Sent', 1), ev(3, 'Rejected', 1)]);
    assert.deepStrictEqual(fromSent.map(s => [s.label, s.event.status]), [['Original', 'Sent'], ['', 'Rejected']]);
    const fromRevised = docs.buildSteps([ev(1, 'Draft', 1), ev(2, 'Sent', 1), ev(3, 'Revised', 2), ev(4, 'Rejected', 2)]);
    assert.deepStrictEqual(fromRevised.map(s => [s.label, s.event.status]), [['Original', 'Sent'], ['V1', 'Revised'], ['', 'Rejected']]);
  });
  await ok('only Draft and Revised are editable; every other status is view-only', () => {
    assert.deepStrictEqual(docs.EDITABLE_STATUSES, ['Draft', 'Revised']);
    ['Draft', 'Revised', undefined].forEach(st => assert.ok(docs.isEditableStatus(st), String(st)));
    ['Sent', 'Revised & Sent', 'Confirmed', 'Completed', 'Rejected'].forEach(st => {
      assert.ok(!docs.isEditableStatus(st), st);
      assert.throws(() => docs.assertEditable({ status: st }), e => e.status === 409, st);
    });
    assert.doesNotThrow(() => docs.assertEditable({ status: 'Draft' }));
    assert.doesNotThrow(() => docs.assertEditable({ status: 'Revised' }));
  });
  await ok('the flow offers only the allowed next statuses', () => {
    assert.deepStrictEqual(docs.nextStatuses('Draft'), ['Sent', 'Rejected']);
    assert.deepStrictEqual(docs.nextStatuses('Sent'), ['Revised', 'Confirmed', 'Rejected']);
    assert.deepStrictEqual(docs.nextStatuses('Revised'), ['Revised & Sent', 'Confirmed', 'Rejected']);
    assert.deepStrictEqual(docs.nextStatuses('Revised & Sent'), ['Revised', 'Confirmed', 'Rejected']);
    assert.deepStrictEqual(docs.nextStatuses('Confirmed'), ['Completed']);
    assert.deepStrictEqual(docs.nextStatuses('Completed'), []);
    assert.deepStrictEqual(docs.nextStatuses('Rejected'), []);
  });

  console.log('Full flow (solution proposal)');
  const REF = 'SLTM-SME-WPE-48213';
  const p = make(REF);
  let originalId;
  await ok('new proposal: Original only; document reference = base ref', async () => {
    const h = await history(p.id);
    assert.strictEqual(h.length, 1); originalId = h[0].id;
    const r = await download(p.id, 'docx');
    assert.strictEqual(r.status, 200, Buffer.from(r.data).toString());
    assert.strictEqual(nameOf(r), `${REF}.docx`);
    assert.ok(wordText(Buffer.from(r.data)).includes(`Reference: ${REF}   Date`));
  });
  let sentEventId;
  await ok('Draft → Sent stays in the Original box (base reference); Draft and Sent are no longer accepted (422)', async () => {
    assert.strictEqual((await setStatus(p.id, 'Sent')).status, 200);
    const h = await history(p.id);
    sentEventId = h[h.length - 1].id;
    const steps = docs.buildSteps(h);
    assert.strictEqual(steps.length, 1);
    assert.deepStrictEqual([steps[0].label, steps[0].event.status], ['Original', 'Sent']);
    const r = await download(p.id, 'docx');
    assert.strictEqual(nameOf(r), `${REF}.docx`);
    assert.ok(wordText(Buffer.from(r.data)).includes(`Reference: ${REF}   Date`));
    for (const s of ['Draft', 'Sent', 'Completed']) { const x = await setStatus(p.id, s); assert.strictEqual(x.status, 422, s); assert.ok(x.data.error); }
    assert.strictEqual((await setStatus(p.id, 'Nonsense')).status, 400);
  });
  await ok('Sent is view-only (409, nothing saved); Sent → Revised opens V1; an edit while Revised stays in V1 with the new content', async () => {
    const cur = (await call('get', `/solution/${p.id}`)).data.proposal;
    const before = (await history(p.id)).length;
    const blocked = await edit(p.id, { ...cur.fields, customer_name: 'Edited Customer' });
    assert.strictEqual(blocked.status, 409, JSON.stringify(blocked.data));
    assert.ok(/set its status to Revised/.test(blocked.data.error), blocked.data.error);
    assert.strictEqual((await call('post', `/solution/${p.id}/regenerate`, { user: { name: 'x' } })).status, 409, 'regenerate is blocked at Sent too');
    assert.strictEqual((await history(p.id)).length, before, 'nothing was added');
    assert.strictEqual((await setStatus(p.id, 'Revised')).status, 200);
    const put = await edit(p.id, { ...cur.fields, customer_name: 'Edited Customer' });
    assert.strictEqual(put.status, 200, JSON.stringify(put.data));
    const h = await history(p.id);
    assert.strictEqual(h[h.length - 1].status, 'Revised');
    const steps = docs.buildSteps(h);
    assert.strictEqual(steps[steps.length - 1].label, 'V1');
    const r = await download(p.id, 'docx');
    assert.strictEqual(nameOf(r), `${REF}-V1.docx`);
    const text = wordText(Buffer.from(r.data));
    assert.ok(text.includes(`Reference: ${REF}-V1`) && text.includes('Customer: Edited Customer'), text.slice(0, 200));
  });
  await ok('Revised → Revised & Sent stays in V1; then Revised again is V2, and Revised & Sent stays in V2', async () => {
    assert.strictEqual((await setStatus(p.id, 'Revised & Sent')).status, 200);
    let steps = docs.buildSteps(await history(p.id));
    assert.deepStrictEqual(steps.map(s => [s.label, s.event.status]), [['Original', 'Sent'], ['V1', 'Revised & Sent']]);
    assert.strictEqual(nameOf(await download(p.id, 'docx')), `${REF}-V1.docx`);
    const sentCur = (await call('get', `/solution/${p.id}`)).data.proposal;
    assert.strictEqual((await edit(p.id, { ...sentCur.fields, customer_name: 'Nope' })).status, 409, 'Revised & Sent is view-only');
    for (const s of ['Sent', 'Draft', 'Revised & Sent', 'Completed']) assert.strictEqual((await setStatus(p.id, s)).status, 422, s);
    assert.strictEqual((await setStatus(p.id, 'Revised')).status, 200);
    assert.strictEqual(nameOf(await download(p.id, 'docx')), `${REF}-V2.docx`);
    assert.strictEqual((await setStatus(p.id, 'Revised & Sent')).status, 200);
    steps = docs.buildSteps(await history(p.id));
    assert.deepStrictEqual(steps.map(s => [s.label, s.event.status]), [['Original', 'Sent'], ['V1', 'Revised & Sent'], ['V2', 'Revised & Sent']]);
    assert.strictEqual(nameOf(await download(p.id, 'docx')), `${REF}-V2.docx`);
  });
  await ok('Confirmed: a new box with no label, the V2 ref (Phase 2 v3), the content of V2; save / regenerate are 409', async () => {
    assert.strictEqual((await setStatus(p.id, 'Confirmed')).status, 200);
    const h = await history(p.id);
    assert.strictEqual(docs.buildSteps(h).length, 4);
    assert.strictEqual(docs.buildSteps(h).pop().label, '');
    const r = await download(p.id, 'docx');
    assert.strictEqual(nameOf(r), `${REF}-V2.docx`);
    const text = wordText(Buffer.from(r.data));
    assert.ok(text.includes(`Reference: ${REF}-V2   Date`) && text.includes('Customer: Edited Customer'), text.slice(0, 200));
    const cur = (await call('get', `/solution/${p.id}`)).data.proposal;
    assert.strictEqual((await edit(p.id, { ...cur.fields, customer_name: 'Nope' })).status, 409);
    assert.strictEqual((await call('post', `/solution/${p.id}/regenerate`, { user: { name: 'x' } })).status, 409);
    assert.strictEqual((await edit(p.id, cur.fields)).status, 409); // an unchanged save is blocked too
    assert.strictEqual((await history(p.id)).length, h.length, 'nothing was added');
    assert.deepStrictEqual(docs.nextStatuses('Confirmed'), ['Completed']);
    assert.strictEqual((await setStatus(p.id, 'Sent')).status, 422);
  });
  await ok('Completed is final (any status → 422); its PDF still downloads; the UAT / agreement can still be added afterwards', async () => {
    const done = await complete(p.id);
    assert.strictEqual(done.status, 200, JSON.stringify(done.data));
    assert.ok((await history(p.id)).pop().documents.uat, 'the UAT is stored on the Completed step');
    for (const s of ['Draft', 'Sent', 'Revised', 'Revised & Sent', 'Confirmed', 'Completed', 'Rejected']) assert.strictEqual((await setStatus(p.id, s)).status, 422, s);
    const h = await history(p.id);
    assert.strictEqual(docs.buildSteps(h).length, 5);
    const upload = type => { const f = new FormData(); f.append('file', new Blob(['%PDF-1.4 ' + type], { type: 'application/pdf' }), `${type}.pdf`); return call('post', `/${p.id}/history/${h[h.length - 1].id}/documents/${type}`, f); };
    const up = await upload('agreement');
    assert.strictEqual(up.status, 200, JSON.stringify(up.data));
    assert.ok(up.data.history.pop().documents.agreement, 'the agreement is stored on the Completed step');
    assert.strictEqual((await upload('uat')).status, 200, 'the UAT can be replaced');
    assert.strictEqual((await upload('creditApproval')).status, 400, 'a Confirmed document is not accepted on the Completed step');
    assert.strictEqual(docs.buildSteps(await history(p.id)).length, 5, 'uploading adds no step');
    const r = await download(p.id, 'pdf');
    assert.strictEqual(r.status, 200); assert.strictEqual(nameOf(r), `${REF}-V2.pdf`);
  });
  await ok('clicking Original downloads the base-ref document with the original content; each step is cached', async () => {
    const r = await download(p.id, 'docx', originalId); // any event of the Original box (Draft or Sent) opens it
    assert.strictEqual(nameOf(r), `${REF}.docx`);
    const text = wordText(Buffer.from(r.data));
    assert.ok(text.includes(`Reference: ${REF}   Date`) && text.includes('Customer: Original Customer'), text.slice(0, 200));
    const dir = path.join(process.env.UPLOADS_DIR, 'proposals', REF, 'versions', 'v1', 'steps', sentEventId); // cached under the box's last event
    assert.ok(fs.existsSync(path.join(dir, 'proposal.docx')), 'cached under versions/v1/steps/<eventId>/');
    fs.unlinkSync(path.join(dir, 'proposal.docx')); // rebuilt when missing
    assert.strictEqual((await download(p.id, 'docx', originalId)).status, 200);
    assert.strictEqual((await download(p.id, 'docx', 'no-such-step')).status, 404);
  });
  await ok('refTagKeys are recorded per content version', () => {
    const rec = storage.getProposalById(p.id);
    assert.ok(rec.versions.every(v => Array.isArray(v.refTagKeys) && v.refTagKeys.includes('ref_no')), JSON.stringify(rec.versions.map(v => v.refTagKeys)));
  });
  await ok('an older snapshot without refTagKeys is worked out once and saved', async () => {
    const q = make('SLTM-SME-WPE-77777');
    storage.updateProposal(q.id, r => ({ ...r, versions: r.versions.map(v => { const { refTagKeys, ...rest } = v; return rest; }) }));
    assert.strictEqual(storage.getProposalById(q.id).versions[0].refTagKeys, undefined);
    assert.strictEqual((await download(q.id, 'docx')).status, 200);
    assert.deepStrictEqual(storage.getProposalById(q.id).versions[0].refTagKeys, ['ref_no']);
  });

  console.log('Admin proposal (reference "SLTM-")');
  await ok('V1 reads SLTM-V1; the Original keeps the base and a clean file name', async () => {
    const a = make('SLTM-');
    assert.strictEqual((await setStatus(a.id, 'Sent')).status, 200);
    assert.strictEqual((await setStatus(a.id, 'Revised')).status, 200);
    const r = await download(a.id, 'docx');
    assert.strictEqual(nameOf(r), 'SLTM-V1.docx');
    assert.ok(wordText(Buffer.from(r.data)).includes('Reference: SLTM-V1'));
    const first = (await history(a.id))[0];
    assert.ok(wordText(Buffer.from((await download(a.id, 'docx', first.id)).data)).includes('Reference: SLTM-   Date'));
  });
  await ok('"SLTM-SME-WPE-" (no Excel ref) reads SLTM-SME-WPE-V1', async () => {
    const a = make('SLTM-SME-WPE-');
    await setStatus(a.id, 'Sent');
    await setStatus(a.id, 'Revised'); // a sent proposal is moved to Revised before it is edited
    const cur = (await call('get', `/solution/${a.id}`)).data.proposal;
    assert.strictEqual((await edit(a.id, { ...cur.fields, customer_name: 'Changed' })).status, 200);
    assert.strictEqual(nameOf(await download(a.id, 'docx')), 'SLTM-SME-WPE-V1.docx');
  });

  console.log('Rejected');
  await ok('Draft → Rejected ends in the same box; the proposal is then view-only (409) and final (422)', async () => {
    const a = make('SLTM-SME-WPE-10001');
    assert.strictEqual((await setStatus(a.id, 'Rejected')).status, 200);
    const h = await history(a.id);
    assert.deepStrictEqual(docs.buildSteps(h).map(s => [s.label, s.event.status]), [['Original', 'Rejected']]);
    const cur = (await call('get', `/solution/${a.id}`)).data.proposal;
    assert.strictEqual((await edit(a.id, { ...cur.fields, customer_name: 'Nope' })).status, 409);
    for (const s of ['Sent', 'Revised', 'Confirmed', 'Completed']) assert.strictEqual((await setStatus(a.id, s)).status, 422, s);
  });
  await ok('Sent → Rejected and Revised → Rejected end in a new box with no label', async () => {
    const a = make('SLTM-SME-WPE-10002');
    await setStatus(a.id, 'Sent');
    assert.strictEqual((await setStatus(a.id, 'Rejected')).status, 200);
    assert.deepStrictEqual(docs.buildSteps(await history(a.id)).map(s => [s.label, s.event.status]), [['Original', 'Sent'], ['', 'Rejected']]);
    const b = make('SLTM-SME-WPE-10003');
    await setStatus(b.id, 'Sent'); await setStatus(b.id, 'Revised');
    assert.strictEqual((await setStatus(b.id, 'Rejected')).status, 200);
    assert.deepStrictEqual(docs.buildSteps(await history(b.id)).map(s => [s.label, s.event.status]), [['Original', 'Sent'], ['V1', 'Revised'], ['', 'Rejected']]);
    assert.strictEqual(nameOf(await download(b.id, 'docx')), 'SLTM-SME-WPE-10003.docx', 'Rejected prints the base reference');
  });
  await ok('Completed can be saved without the UAT (it is optional for now)', async () => {
    const b = make('SLTM-SME-WPE-10005');
    await setStatus(b.id, 'Sent'); await setStatus(b.id, 'Confirmed');
    const x = await setStatus(b.id, 'Completed');
    assert.strictEqual(x.status, 200, JSON.stringify(x.data));
    assert.strictEqual((await call('get', `/${b.id}/history`)).data.history.pop().status, 'Completed');
  });

  server.close();
  console.log(`\n${passed} passed${process.exitCode ? ', some FAILED' : ''}`);
  fs.rmSync(tmp, { recursive: true, force: true });
})();
