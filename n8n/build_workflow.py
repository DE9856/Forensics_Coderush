"""Rebuild n8n/epr-alerts.workflow.json from its parts (run after editing telegram-messages.js):

    python n8n/build_workflow.py

Webhook -> Audit notice to HTML -> Send email -> Telegram messages (Code: one item per linked person) -> Telegram
(retries 3x) -> Respond to app.
Node ids are uuid5 of the node name, so rebuilding gives the same file. No credentials or secrets go in it.
"""
import json
import os
import uuid

HERE = os.path.dirname(os.path.abspath(__file__))
FILE = os.path.join(HERE, "epr-alerts.workflow.json")
NS = uuid.UUID("6ba7b811-9dad-11d1-80b4-00c04fd430c8")

RESPOND = (
    "={{ (() => {"
    " const e = $('Send email').first().json.error;"
    " const msgs = $('Telegram messages').all();"
    " const sent = $('Telegram').all();"
    " const bad = sent.filter(i => i.json.error);"
    " const none = msgs.length === 1 && msgs[0].json.none;"
    " return {"
    " email: e ? 'failed: ' + (e.message || e) : 'sent',"
    " telegram: none ? null : bad.length ? 'failed: ' + bad.length + ' of ' + sent.length + ' chats: ' + (bad[0].json.error.message || bad[0].json.error)"
    " : 'sent' + (sent.length > 1 ? ' to ' + sent.length + ' chats' : ''),"
    " chats: none ? [] : msgs.map((m, k) => ({ name: m.json.name, role: m.json.role, ok: !(sent[k] && sent[k].json.error) }))"
    " }; })() }}"
)


def node_id(name):
    return str(uuid.uuid5(NS, "epr-alerts/" + name))


def main():
    with open(FILE, encoding="utf-8") as f:
        wf = json.load(f)
    with open(os.path.join(HERE, "telegram-messages.js"), encoding="utf-8") as f:
        code = f.read()
    nodes = {n["name"]: n for n in wf["nodes"]}

    code_node = nodes.get("Telegram messages") or {
        "name": "Telegram messages", "type": "n8n-nodes-base.code", "typeVersion": 2, "id": node_id("Telegram messages")}
    code_node["parameters"] = {"mode": "runOnceForAllItems", "jsCode": code}
    nodes["Telegram messages"] = code_node

    tg = nodes["Telegram"]
    tg["parameters"]["chatId"] = "={{ $json.chat_id }}"
    tg["parameters"]["text"] = "={{ $json.text }}"
    tg.update(retryOnFail=True, maxTries=3, waitBetweenTries=1000)    # a dropped connection to Telegram gets 2 more tries
    nodes["Respond to app"]["parameters"]["responseBody"] = RESPOND

    order = ["Webhook", "Audit notice to HTML", "Send email", "Telegram messages", "Telegram", "Respond to app"]
    for i, name in enumerate(order):
        nodes[name]["position"] = [i * 220, 0]
    wf["nodes"] = [nodes[n] for n in order]
    wf["connections"] = {a: {"main": [[{"node": b, "type": "main", "index": 0}]]} for a, b in zip(order, order[1:])}

    with open(FILE, "w", encoding="utf-8", newline="\n") as f:
        json.dump(wf, f, indent=2, ensure_ascii=False)
        f.write("\n")
    print(f"wrote {os.path.relpath(FILE)}: " + " -> ".join(order))


if __name__ == "__main__":
    main()
