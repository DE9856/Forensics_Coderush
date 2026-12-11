// Code node "Telegram messages" in epr-alerts.workflow.json (kept here so it can be read and tested).
// One item per Telegram chat in the payload's telegram_targets, each with a message written for that reader:
// the group gets the brand summary; a monitor, a plant owner and a company each get their own wording.
// Copy changes into the workflow with: python n8n/build_workflow.py
const b = $('Webhook').first().json.body;
const r = b.recycler;
const score = Math.round(r.score);
const brands = b.brands || [];
const why = r.reasons.map((x) => '• ' + x.label + ': ' + x.text).join('\n');
const tail = '\n\nReport: ' + b.report_url;
const t = (n) => Math.round(n).toLocaleString('en-IN') + ' t';

function text(target) {
  if (target.role === 'plant') {
    return '⚠️ Your plant ' + r.name + ' (' + r.id + ') has been flagged for audit: ' + r.band + ' risk, score ' + score + '/100.\n\n'
      + 'What the checks found:\n' + why + '\n\nExpect the regulator to ask for your electricity bills, e-way bills and sales records.' + tail;
  }
  if (target.role === 'company') {
    const mine = brands.find((x) => x.id === target.entity);
    return '⚠️ Certificate risk: ' + r.name + ' (' + r.id + ', ' + r.state + ') is now ' + r.band + ' risk, score ' + score + '/100.\n\n'
      + (mine ? 'You (' + mine.name + ') hold ' + t(mine.tonnes) + ' of EPR certificates from this recycler.' : 'You bought EPR certificates from this recycler.')
      + ' If they are fake, your EPR return is short by that amount: check them before filing.\n\n'
      + 'Why: ' + r.reasons.map((x) => x.label).join(', ') + tail;
  }
  if (target.role === 'monitor') {
    return '⚠️ Audit recommended: ' + r.name + ' (' + r.id + ', ' + r.state + '), ' + r.band + ' risk, score ' + score + '/100'
      + (r.previous_score == null ? ' (test alert).' : ' (was ' + Math.round(r.previous_score) + ').') + '\n\n'
      + why + '\n\n' + (brands.length ? 'Brands exposed: ' + brands.map((x) => x.name + ' ' + t(x.tonnes)).join(', ') + '.' : 'No brand holds its certificates yet.')
      + '\nThe full audit notice is in your email.' + tail;
  }
  // the group: who holds this recycler's certificates
  return '⚠️ EPR-Forensics alert\n' + r.name + ' (' + r.id + ', ' + r.state + ') is now ' + r.band + ' risk: score ' + score + '/100.\n\n'
    + (brands.length ? 'Brands holding its certificates:\n' + brands.map((x) => '• ' + x.name + ': ' + t(x.tonnes)).join('\n')
      + '\n\nCheck these certificates before filing your EPR return.' : 'No brand holds its certificates yet.')
    + '\n\nWhy: ' + r.reasons.map((x) => x.label).join(', ') + tail;
}

let targets = b.telegram_targets;
if (!targets) targets = b.telegram_chat_id ? [{ chat_id: String(b.telegram_chat_id), role: 'group', name: 'group' }] : [];
if (!targets.length) return [{ json: { chat_id: '', text: '', none: true } }];
return targets.map((x) => ({ json: { chat_id: String(x.chat_id), name: x.name, role: x.role, text: text(x) } }));
