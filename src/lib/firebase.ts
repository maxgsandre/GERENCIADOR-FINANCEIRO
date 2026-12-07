import { initializeApp } from 'firebase/app';
import { getAuth, connectAuthEmulator } from 'firebase/auth';
import { getFirestore, connectFirestoreEmulator } from 'firebase/firestore';

type Ambiente = Record<string, string | boolean | undefined>;

// No navegador o Vite injeta import.meta.env. Fora dele (o comando de
// scripts/fin, rodando em Node) import.meta.env não existe e a configuração vem
// de process.env. A expressão import.meta.env fica literal de propósito: é ela
// que o Vite substitui no build.
const ambiente: Ambiente =
  (import.meta.env as Ambiente | undefined) ??
  (globalThis as { process?: { env: Ambiente } }).process?.env ??
  {};

const texto = (chave: string): string | undefined => {
  const valor = ambiente[chave];
  return typeof valor === 'string' ? valor : undefined;
};

// Configuração do Firebase
const firebaseConfig = {
  apiKey: texto('VITE_FIREBASE_API_KEY'),
  authDomain: texto('VITE_FIREBASE_AUTH_DOMAIN'),
  projectId: texto('VITE_FIREBASE_PROJECT_ID'),
  storageBucket: texto('VITE_FIREBASE_STORAGE_BUCKET'),
  messagingSenderId: texto('VITE_FIREBASE_MESSAGING_SENDER_ID'),
  appId: texto('VITE_FIREBASE_APP_ID'),
};

// Initialize Firebase
const app = initializeApp(firebaseConfig);

// Initialize Firebase Authentication and get a reference to the service
export const auth = getAuth(app);

// Initialize Cloud Firestore and get a reference to the service
export const db = getFirestore(app);

// Para desenvolvimento com emuladores (opcional)
try {
  const useEmulator = texto('VITE_USE_FIREBASE_EMULATOR') === 'true';
  const isDevelopment = ambiente.DEV === true;
  
  if (isDevelopment && useEmulator) {
    // 127.0.0.1 em vez de localhost: em algumas maquinas Windows o nome resolve
    // apenas para ::1, e o emulador escuta so em IPv4 -- a conexao falharia.
    connectAuthEmulator(auth, 'http://127.0.0.1:9099', { disableWarnings: true });
    connectFirestoreEmulator(db, '127.0.0.1', 8080);
  }
} catch (_error) {
  // Silenciar detalhes para evitar exposição de dados sensíveis
  console.log('Firebase emulators connection skipped');
}

export default app;