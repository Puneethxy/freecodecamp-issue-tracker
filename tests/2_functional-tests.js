const chai = require('chai');
const chaiHttp = require('chai-http');
const { randomUUID } = require('node:crypto');
const server = require('../server');
const { assert } = chai;

chai.use(chaiHttp);

suite('Functional Tests', function () {
  const project = '/api/issues/qa-tests-' + randomUUID();
  const required = { issue_title: 'Sample issue', issue_text: 'Steps to reproduce', created_by: 'QA' };
  const tracked = new Set();
  const all = query => chai.request(server).get(project).query(query || {});
  const update = data => chai.request(server).put(project).type('form').send(data);
  const remove = data => chai.request(server).delete(project).type('form').send(data);

  async function create(fields = {}) {
    const payload = { ...required, ...fields };
    const result = await chai.request(server).post(project).type('form').send(payload);
    if (result.body._id) tracked.add(result.body._id);
    assert.strictEqual(result.status, 200);
    return result.body;
  }

  suiteTeardown(async function () {
    for (const _id of tracked) await remove({ _id });
  });

  test('creates an issue with all fields', async function () {
    const issue = await create({ assigned_to: 'Alex', status_text: 'Queued' });
    assert.include(issue, { ...required, assigned_to: 'Alex', status_text: 'Queued', open: true });
    assert.isString(issue._id);
    assert.isTrue(Number.isFinite(Date.parse(issue.created_on)));
    assert.strictEqual(issue.updated_on, issue.created_on);
  });

  test('creates an issue with only required fields', async function () {
    assert.include(await create(), { ...required, assigned_to: '', status_text: '', open: true });
  });

  test('rejects missing required fields', async function () {
    assert.deepEqual(await create({ issue_text: '' }), { error: 'required field(s) missing' });
  });

  test('lists issues for the project', async function () {
    const issue = await create();
    const res = await all();
    assert.strictEqual(res.status, 200);
    assert.deepInclude(res.body, issue);
    const other = await chai.request(server).get(project + '-different');
    assert.deepEqual(other.body, []);
  });

  test('filters by one field', async function () {
    const wanted = await create({ assigned_to: 'Single filter' });
    const res = await all({ assigned_to: 'Single filter' });
    assert.deepEqual(res.body, [wanted]);
  });

  test('filters by multiple fields', async function () {
    const wanted = await create({ assigned_to: 'Multiple filters' });
    await create({ assigned_to: 'Multiple filters' });
    await update({ _id: wanted._id, open: false });
    const res = await all({ assigned_to: 'Multiple filters', open: false });
    assert.lengthOf(res.body, 1);
    assert.include(res.body[0], { _id: wanted._id, open: false });
  });

  test('updates one field and its timestamp', async function () {
    const issue = await create();
    const res = await update({ _id: issue._id, issue_title: 'New title' });
    assert.deepEqual(res.body, { result: 'successfully updated', _id: issue._id });
    const [updated] = (await all({ _id: issue._id })).body;
    assert.strictEqual(updated.issue_title, 'New title');
    assert.isAbove(Date.parse(updated.updated_on), Date.parse(issue.updated_on));
  });

  test('updates multiple fields', async function () {
    const { _id } = await create();
    const res = await update({ _id, status_text: 'Done', assigned_to: 'Pat', open: false });
    assert.deepEqual(res.body, { result: 'successfully updated', _id });
    assert.include((await all({ _id })).body[0], { status_text: 'Done', assigned_to: 'Pat', open: false });
  });

  test('rejects an update with no ID', async function () {
    assert.deepEqual((await update({ issue_title: 'No ID' })).body, { error: 'missing _id' });
  });

  test('rejects an update with no changes', async function () {
    const { _id } = await create();
    assert.deepEqual((await update({ _id })).body, { error: 'no update field(s) sent', _id });
  });

  test('rejects updating an invalid ID', async function () {
    const _id = 'invalid-id';
    assert.deepEqual((await update({ _id, issue_title: 'No issue' })).body, { error: 'could not update', _id });
  });

  test('deletes an issue', async function () {
    const { _id } = await create();
    assert.deepEqual((await remove({ _id })).body, { result: 'successfully deleted', _id });
    tracked.delete(_id);
    assert.deepEqual((await all({ _id })).body, []);
  });

  test('rejects deleting an invalid ID', async function () {
    const _id = 'invalid-id';
    assert.deepEqual((await remove({ _id })).body, { error: 'could not delete', _id });
  });

  test('rejects a delete with no ID', async function () {
    assert.deepEqual((await remove({})).body, { error: 'missing _id' });
  });
});
