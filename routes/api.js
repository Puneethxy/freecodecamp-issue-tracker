'use strict';

const { randomUUID } = require('node:crypto');
const { mkdirSync, readFileSync, renameSync, writeFileSync } = require('node:fs');
const { join } = require('node:path');

const requiredFields = ['issue_title', 'issue_text', 'created_by'];
const optionalFields = ['assigned_to', 'status_text'];
const textFields = [...requiredFields, ...optionalFields];
const filterFields = [...textFields, '_id', 'open', 'created_on', 'updated_on'];
const isText = value => typeof value === 'string';
const hasText = value => isText(value) && value.trim() !== '';

module.exports = function (app, persistent = true) {
  const directory = join(__dirname, '..', '.data');
  const filename = join(directory, 'issues.json');
  let issues = [];
  try {
    if (persistent) issues = JSON.parse(readFileSync(filename, 'utf8'));
  } catch (err) {
    if (err.code !== 'ENOENT') throw err;
  }

  function save(nextIssues) {
    if (persistent) {
      mkdirSync(directory, { recursive: true });
      const temporary = filename + '.tmp';
      writeFileSync(temporary, JSON.stringify(nextIssues), 'utf8');
      renameSync(temporary, filename);
    }
    issues = nextIssues;
  }

  function findIndex(project, id) {
    return issues.findIndex(entry => entry.project === project && entry.issue._id === id);
  }

  app.route('/api/issues/:project')
    .get((req, res) => {
      const filters = Object.entries(req.query);
      const matches = issues
        .filter(entry => entry.project === req.params.project)
        .map(entry => entry.issue)
        .filter(issue => filters.every(([field, value]) =>
          filterFields.includes(field) && isText(value) && String(issue[field]) === value
        ));
      return res.json(matches);
    })

    .post((req, res) => {
      if (!requiredFields.every(field => hasText(req.body[field]))) {
        return res.json({ error: 'required field(s) missing' });
      }

      const now = new Date().toISOString();
      const issue = Object.fromEntries(textFields.map(field => [
        field, isText(req.body[field]) ? req.body[field] : ''
      ]));
      Object.assign(issue, { _id: randomUUID(), created_on: now, updated_on: now, open: true });
      save([...issues, { project: req.params.project, issue }]);
      return res.json(issue);
    })

    .put((req, res) => {
      const { _id, open } = req.body;
      if (!_id) return res.json({ error: 'missing _id' });

      const changes = Object.fromEntries(textFields
        .filter(field => isText(req.body[field]) && req.body[field] !== '')
        .map(field => [field, req.body[field]]));
      if (open === true || open === false || open === 'true' || open === 'false') {
        changes.open = open === true || open === 'true';
      }
      if (Object.keys(changes).length === 0) {
        return res.json({ error: 'no update field(s) sent', _id });
      }

      const index = findIndex(req.params.project, _id);
      if (index < 0) return res.json({ error: 'could not update', _id });

      const current = issues[index];
      const updated_on = new Date(Math.max(Date.now(), Date.parse(current.issue.updated_on) + 1)).toISOString();
      const nextIssues = issues.slice();
      nextIssues[index] = { ...current, issue: { ...current.issue, ...changes, updated_on } };
      try {
        save(nextIssues);
      } catch {
        return res.json({ error: 'could not update', _id });
      }
      return res.json({ result: 'successfully updated', _id });
    })

    .delete((req, res) => {
      const { _id } = req.body;
      if (!_id) return res.json({ error: 'missing _id' });
      const index = findIndex(req.params.project, _id);
      if (index < 0) return res.json({ error: 'could not delete', _id });
      try {
        save(issues.filter((entry, position) => position !== index));
      } catch {
        return res.json({ error: 'could not delete', _id });
      }
      return res.json({ result: 'successfully deleted', _id });
    });
};
