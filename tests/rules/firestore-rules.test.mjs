/* Simulación de las reglas de seguridad de Firestore contra el emulador.
   npm run test:rules */
import { test, before, after, beforeEach } from 'node:test';
import { readFileSync } from 'node:fs';
import { initializeTestEnvironment, assertSucceeds, assertFails } from '@firebase/rules-unit-testing';
import { doc, setDoc, getDoc, getDocs, deleteDoc, updateDoc, collection, query, where, serverTimestamp, Bytes, writeBatch } from 'firebase/firestore';

let env;
const B = n => Bytes.fromUint8Array(new Uint8Array(n).fill(7));
const GEN = 'a1b2c3d4e5f6a1b2c3d4e5f6';
const keys = () => ({ v: 1, kdf: 'PBKDF2-SHA256', iter: 600000, salt: B(16), iv: B(12), wk: B(48), rsalt: B(16), riv: B(12), rwk: B(48), at: serverTimestamp() });
const head = (rev, extra) => Object.assign({ v: 1, rev, gen: GEN, n: 1, size: 100, dev: 'dev1', at: serverTimestamp() }, extra || {});
const chunk = (i, size, extra) => Object.assign({ gen: GEN, i, d: B(size || 100) }, extra || {});

const verified = uid => env.authenticatedContext(uid, { email: uid + '@x.es', email_verified: true }).firestore();
const unverified = uid => env.authenticatedContext(uid, { email: uid + '@x.es', email_verified: false }).firestore();
const anon = () => env.unauthenticatedContext().firestore();

before(async () => {
  env = await initializeTestEnvironment({
    projectId: 'demo-bioflow',
    firestore: { rules: readFileSync(new URL('../../firestore.rules', import.meta.url), 'utf8'), host: '127.0.0.1', port: 8080 }
  });
});
after(async () => { await env.cleanup(); });
beforeEach(async () => { await env.clearFirestore(); });

test('el dueño verificado guarda y lee sus claves, cabecera y trozos', async () => {
  const db = verified('alice');
  await assertSucceeds(setDoc(doc(db, 'users/alice/meta/keys'), keys()));
  await assertSucceeds(getDoc(doc(db, 'users/alice/meta/keys')));
  await assertSucceeds(setDoc(doc(db, `users/alice/chunks/${GEN}_0`), chunk(0)));
  await assertSucceeds(setDoc(doc(db, 'users/alice/meta/head'), head(1)));
  await assertSucceeds(getDocs(query(collection(db, 'users/alice/chunks'), where('gen', '==', GEN))));
});

test('otro usuario no puede leer ni escribir nada ajeno', async () => {
  await setDoc(doc(verified('alice'), 'users/alice/meta/keys'), keys());
  await setDoc(doc(verified('alice'), `users/alice/chunks/${GEN}_0`), chunk(0));
  const bob = verified('bob');
  await assertFails(getDoc(doc(bob, 'users/alice/meta/keys')));
  await assertFails(getDoc(doc(bob, `users/alice/chunks/${GEN}_0`)));
  await assertFails(getDocs(collection(bob, 'users/alice/chunks')));
  await assertFails(setDoc(doc(bob, 'users/alice/meta/head'), head(1)));
  await assertFails(deleteDoc(doc(bob, 'users/alice/meta/keys')));
});

test('sin sesión o sin correo verificado no hay acceso', async () => {
  await assertFails(getDoc(doc(anon(), 'users/alice/meta/keys')));
  await assertFails(setDoc(doc(anon(), 'users/alice/meta/keys'), keys()));
  await assertFails(setDoc(doc(unverified('alice'), 'users/alice/meta/keys'), keys()));
  await assertFails(getDoc(doc(unverified('alice'), 'users/alice/meta/head')));
});

test('no se puede listar la colección de usuarios ni escribir fuera de users/{uid}', async () => {
  const db = verified('alice');
  await assertFails(getDocs(collection(db, 'users')));
  await assertFails(setDoc(doc(db, 'otros/x'), { a: 1 }));
  await assertFails(setDoc(doc(db, 'users/alice'), { a: 1 }));
  await assertFails(setDoc(doc(db, 'users/alice/meta/otro'), { a: 1 }));
});

test('las claves deben tener la forma exacta (sin campos extra ni en claro)', async () => {
  const db = verified('alice');
  await assertFails(setDoc(doc(db, 'users/alice/meta/keys'), Object.assign(keys(), { clave: 'texto' })));
  await assertFails(setDoc(doc(db, 'users/alice/meta/keys'), Object.assign(keys(), { iter: 1000 })));
  await assertFails(setDoc(doc(db, 'users/alice/meta/keys'), Object.assign(keys(), { wk: B(32) })));
  await assertFails(setDoc(doc(db, 'users/alice/meta/keys'), Object.assign(keys(), { salt: 'abc' })));
});

test('la revisión de la cabecera sólo avanza de uno en uno', async () => {
  const db = verified('alice');
  await assertFails(setDoc(doc(db, 'users/alice/meta/head'), head(5)));
  await assertSucceeds(setDoc(doc(db, 'users/alice/meta/head'), head(1)));
  await assertFails(setDoc(doc(db, 'users/alice/meta/head'), head(1)));
  await assertFails(setDoc(doc(db, 'users/alice/meta/head'), head(3)));
  await assertSucceeds(setDoc(doc(db, 'users/alice/meta/head'), head(2)));
  await assertFails(setDoc(doc(db, 'users/alice/meta/head'), head(3, { extra: true })));
  await assertFails(setDoc(doc(db, 'users/alice/meta/head'), head(3, { gen: 'no-valido' })));
});

test('los trozos: tamaño máximo, id coherente y sin modificaciones', async () => {
  const db = verified('alice');
  await assertSucceeds(setDoc(doc(db, `users/alice/chunks/${GEN}_1`), chunk(1, 716800)));
  await assertFails(setDoc(doc(db, `users/alice/chunks/${GEN}_2`), chunk(2, 716801)));
  await assertFails(setDoc(doc(db, `users/alice/chunks/${GEN}_9`), chunk(3)));
  await assertFails(setDoc(doc(db, `users/alice/chunks/${GEN}_100`), chunk(100)));
  await assertFails(setDoc(doc(db, `users/alice/chunks/${GEN}_4`), chunk(4, 10, { texto: 'en claro' })));
  await assertFails(updateDoc(doc(db, `users/alice/chunks/${GEN}_1`), { d: B(5) }));
  await assertSucceeds(deleteDoc(doc(db, `users/alice/chunks/${GEN}_1`)));
});

test('escritura por lotes como la de la app', async () => {
  const db = verified('alice');
  const b = writeBatch(db);
  for (let i = 0; i < 3; i++) b.set(doc(db, `users/alice/chunks/${GEN}_${i}`), chunk(i, 1000));
  await assertSucceeds(b.commit());
});
