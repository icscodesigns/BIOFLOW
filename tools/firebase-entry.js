/* Sólo las piezas de Firebase que usa SmartFlow. tools/build-firebase-sdk.mjs
   lo empaqueta (esbuild, minificado), lo comprime y lo incrusta en
   bioflow.html. Se carga únicamente cuando el usuario usa la cuenta en la nube. */
export { initializeApp } from 'firebase/app';
export {
  initializeAuth, indexedDBLocalPersistence, browserLocalPersistence, inMemoryPersistence,
  createUserWithEmailAndPassword, signInWithEmailAndPassword, signOut,
  sendEmailVerification, sendPasswordResetEmail, onAuthStateChanged,
  reauthenticateWithCredential, EmailAuthProvider, updatePassword, deleteUser,
  connectAuthEmulator, reload
} from 'firebase/auth';
export {
  getFirestore, doc, getDoc, setDoc, deleteDoc, writeBatch,
  collection, getDocs, query, where, serverTimestamp, Bytes,
  runTransaction, connectFirestoreEmulator, terminate
} from 'firebase/firestore/lite';
