// Salvataggio su disco: una scrittura al massimo ogni 300 ms, atomica.
import { mkdirSync, readFileSync, renameSync, writeFileSync } from 'node:fs';
import { rename, writeFile } from 'node:fs/promises';
import { join } from 'node:path';

export class Store {
  constructor(dir) {
    this.file = join(dir, 'partita.json');
    this.ok = true;
    this.timer = null;
    try { mkdirSync(dir, { recursive: true }); } catch (e) { this.#fail(e); }
  }
  #fail(e) {
    if (this.ok) console.error(`Salvataggio non riuscito (${e.message}): se il server si riavvia la partita si perde`);
    this.ok = false;
  }
  load() {
    try { return JSON.parse(readFileSync(this.file, 'utf8')); }
    catch (e) {
      if (e.code !== 'ENOENT') console.error(`Partita salvata illeggibile, riparto da zero: ${e.message}`);
      return null;
    }
  }
  save(game) {
    this.dirty = true;
    this.timer ??= setTimeout(() => this.#write(game), 300);
  }
  async #write(game) {
    this.dirty = false;
    try {
      await writeFile(this.file + '.tmp', JSON.stringify(game));
      await rename(this.file + '.tmp', this.file);
      this.ok = true;
    } catch (e) { this.#fail(e); }
    this.timer = null;
    if (this.dirty) this.save(game); // cambiata durante la scrittura
  }
  flush(game) {
    clearTimeout(this.timer);
    try { writeFileSync(this.file + '.fin', JSON.stringify(game)); renameSync(this.file + '.fin', this.file); }
    catch (e) { this.#fail(e); }
  }
}
