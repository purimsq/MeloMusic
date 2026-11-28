// Firebase Enterprise Client Configuration for MUSE
import { initializeApp, getApps, getApp } from 'firebase/app';
import { initializeAuth, getAuth, GoogleAuthProvider, browserLocalPersistence, indexedDBLocalPersistence } from 'firebase/auth';
import { getFirestore } from 'firebase/firestore';

const env = (typeof import.meta !== 'undefined' && import.meta.env) ? import.meta.env : {};
export const firebaseConfig = {
  apiKey: env.VITE_FIREBASE_API_KEY || 'AIzaSyCWsTjzGo1m4wk-dx2vrfcfFCrJZHkbAVE',
  authDomain: env.VITE_FIREBASE_AUTH_DOMAIN || 'melo-bc6cc.firebaseapp.com',
  projectId: env.VITE_FIREBASE_PROJECT_ID || 'melo-bc6cc',
  storageBucket: env.VITE_FIREBASE_STORAGE_BUCKET || 'melo-bc6cc.firebasestorage.app',
  messagingSenderId: env.VITE_FIREBASE_MESSAGING_SENDER_ID || '524826675391',
  appId: env.VITE_FIREBASE_APP_ID || '1:524826675391:web:bfed19776d4af523635e0a',
  measurementId: env.VITE_FIREBASE_MEASUREMENT_ID || 'G-HDBBY0XKGV'
};

// Safe, resilient initialization
let appInstance = null;
let authInstance = null;
let dbInstance = null;
let googleProviderInstance = null;

try {
  if (firebaseConfig.apiKey) {
    if (getApps().length === 0) {
      appInstance = initializeApp(firebaseConfig);
    } else {
      appInstance = getApp();
    }
    try {
      authInstance = initializeAuth(appInstance, {
        persistence: [indexedDBLocalPersistence, browserLocalPersistence]
      });
    } catch (initErr) {
      authInstance = getAuth(appInstance);
    }
    dbInstance = getFirestore(appInstance);
    googleProviderInstance = new GoogleAuthProvider();
    googleProviderInstance.setCustomParameters({ prompt: 'select_account' });
  } else {
    console.warn('Firebase API key not provided, running in local-first mode');
  }
} catch (err) {
  console.warn('Firebase initialization resilient notice:', err);
}

export const app = appInstance;
export const auth = authInstance;
export const db = dbInstance;
export const googleProvider = googleProviderInstance;
