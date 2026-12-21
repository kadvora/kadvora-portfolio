import { DatabaseSync } from 'node:sqlite';
import { join } from 'node:path';
import { existsSync } from 'node:fs';

const file = join(process.env.CHAT_DATA_DIR || '.chat-data', 'chat.sqlite');
if (!existsSync(file)) {
  console.log('Sin conversaciones reportadas.');
} else {
  const db = new DatabaseSync(file);
  db.prepare('DELETE FROM reports WHERE created <= ?').run(Date.now() - 30 * 86400000);
  const rows = db.prepare('SELECT id, created, transcript FROM reports ORDER BY id DESC');
  for (const { id, created, transcript } of rows.iterate()) {
    console.log(JSON.stringify({ id, date: new Date(created), turns: JSON.parse(transcript) }, null, 2));
  }
  db.close();
}
