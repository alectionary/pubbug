# Private evidence

Only the PubBug operator should use this inbox. Check for new receipts each day from a trusted terminal. The list excludes messages and contact details.

```sh
ssh root@atlas 'cd /var/lib/pubbug && /usr/local/bin/node --input-type=module -' < scripts/private-inbox.mjs
```

To inspect one message in private, append its 24-character receipt after the dash inside the quotes. Add `reviewed` after the receipt to mark it handled. The active inbox excludes messages at 30 days. The store removes expired rows on startup and hourly. Infrastructure backups may retain older data.

Treat every submission and link as untrusted. Do not copy private text into public records, issue trackers, AI tools or logs. Compare the identified revision against the evidence. Ask for explicit permission before quoting any part of a private message. A public reply is a separate submission. Publish any correction against the affected case with its reason and public evidence.
