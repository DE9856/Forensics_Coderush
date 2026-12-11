// Code node "Telegram messages" in epr-alerts.workflow.json (kept here so it can be read and tested).
// One item per Telegram chat in the payload's telegram_targets (people who pressed Connect Telegram),
// each with a message written for that reader: a monitor, a plant owner and a company get their own wording.
// The app now writes each text itself (features/messages.py) and sends it as target.text; the wording below is
// only a fallback for older payloads without it. Copy changes into the workflow with: python n8n/build_workflow.py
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
  // monitor
  return '⚠️ Audit recommended: ' + r.name + ' (' + r.id + ', ' + r.state + '), ' + r.band + ' risk, score ' + score + '/100'
    + (r.previous_score == null ? ' (test alert).' : ' (was ' + Math.round(r.previous_score) + ').') + '\n\n'
    + why + '\n\n' + (brands.length ? 'Brands exposed: ' + brands.map((x) => x.name + ' ' + t(x.tonnes)).join(', ') + '.' : 'No brand holds its certificates yet.')
    + '\nThe full audit notice is in your email.' + tail;
}

const targets = b.telegram_targets || [];
if (!targets.length) return [{ json: { chat_id: '', text: '', none: true } }];
return targets.map((x) => ({ json: { chat_id: String(x.chat_id), name: x.name, role: x.role, text: x.text || text(x) } }));
