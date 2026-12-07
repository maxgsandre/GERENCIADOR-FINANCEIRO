/**
 * Conexão do comando `fin` com o Firebase, agindo como o usuário do sistema.
 *
 * A chave de conta de serviço é usada para UMA coisa: gerar um token de login
 * para o usuário. A partir daí, leituras e gravações passam pelo mesmo SDK
 * cliente do app, autenticado como esse usuário — então as regras do Firestore
 * (`request.auth.uid == userId`) continuam valendo, e o comando não consegue
 * fazer nada que o próprio usuário não conseguiria pela tela.
 *
 * Ambientes:
 *   emulador  → Firebase Emulator Suite local, com o usuário do seed;
 *   homolog   → lê .env.fin.homolog.local;
 *   producao  → lê .env.fin.producao.local.
 *
 * Cada .env.fin.<ambiente>.local (fora do git, pelo padrão `.env.*.local`) tem
 * as variáveis VITE_FIREBASE_* do projeto, FIN_CHAVE_ADMIN com o caminho da
 * chave e, opcionalmente, FIN_EMAIL.
 */
import { existsSync, readFileSync } from 'node:fs';
import { resolve } from 'node:path';

export const AMBIENTES = ['emulador', 'homolog', 'producao'] as const;
export type Ambiente = (typeof AMBIENTES)[number];

export interface Sessao {
  ambiente: Ambiente;
  projeto: string;
  uid: string;
  email: string;
}

const RAIZ = process.cwd();

const PROJETO_EMULADOR = 'demo-gerenciador-financeiro';

const prepararEmulador = () => {
  process.env.VITE_FIREBASE_PROJECT_ID = PROJETO_EMULADOR;
  process.env.VITE_FIREBASE_API_KEY = 'emulador';
  process.env.VITE_FIREBASE_AUTH_DOMAIN = `${PROJETO_EMULADOR}.firebaseapp.com`;
  process.env.FIREBASE_AUTH_EMULATOR_HOST = '127.0.0.1:9099';
  process.env.FIN_EMAIL ??= 'teste@exemplo.local';
};

const carregarAmbiente = (ambiente: Exclude<Ambiente, 'emulador'>) => {
  const arquivo = resolve(RAIZ, `.env.fin.${ambiente}.local`);
  if (!existsSync(arquivo)) {
    throw new Error(`Configuração de ${ambiente} não encontrada: ${arquivo}`);
  }
  process.loadEnvFile(arquivo);
  for (const obrigatoria of ['VITE_FIREBASE_PROJECT_ID', 'VITE_FIREBASE_API_KEY', 'FIN_CHAVE_ADMIN']) {
    if (!process.env[obrigatoria]) throw new Error(`Falta ${obrigatoria} em ${arquivo}`);
  }
};

type AdminAuth = import('firebase-admin/auth').Auth;

const acharUsuario = async (adminAuth: AdminAuth, email?: string) => {
  if (email) return adminAuth.getUserByEmail(email);
  const { users } = await adminAuth.listUsers(10);
  if (users.length === 1) return users[0];
  throw new Error(
    users.length === 0
      ? 'O projeto não tem nenhum usuário.'
      : `O projeto tem mais de um usuário (${users.map((u) => u.email).join(', ')}). ` +
          'Defina FIN_EMAIL no .env.fin.<ambiente>.local.'
  );
};

export const conectar = async (ambiente: Ambiente): Promise<Sessao> => {
  if (ambiente === 'emulador') prepararEmulador();
  else carregarAmbiente(ambiente);

  const projeto = process.env.VITE_FIREBASE_PROJECT_ID as string;

  // --- Admin: só para gerar o token do usuário ---
  const { initializeApp, cert } = await import('firebase-admin/app');
  const { getAuth: getAdminAuth } = await import('firebase-admin/auth');

  let adminApp;
  if (ambiente === 'emulador') {
    adminApp = initializeApp({ projectId: projeto }, 'fin-admin');
  } else {
    const chave = JSON.parse(readFileSync(resolve(RAIZ, process.env.FIN_CHAVE_ADMIN as string), 'utf8'));
    // Trava contra misturar ambientes: chave de um projeto, configuração de outro.
    if (chave.project_id !== projeto) {
      throw new Error(
        `A chave é do projeto "${chave.project_id}", mas a configuração de ${ambiente} aponta para "${projeto}". Nada foi feito.`
      );
    }
    adminApp = initializeApp({ credential: cert(chave), projectId: projeto }, 'fin-admin');
  }

  const adminAuth = getAdminAuth(adminApp);
  const usuario = await acharUsuario(adminAuth, process.env.FIN_EMAIL);
  const token = await adminAuth.createCustomToken(usuario.uid);

  // --- Cliente: o mesmo SDK e a mesma configuração do app ---
  const { auth, db, signInWithCustomToken, connectAuthEmulator, connectFirestoreEmulator } = await import(
    './sdk'
  );

  if (ambiente === 'emulador') {
    connectAuthEmulator(auth, 'http://127.0.0.1:9099', { disableWarnings: true });
    connectFirestoreEmulator(db, '127.0.0.1', 8080);
  }

  const credencial = await signInWithCustomToken(auth, token);
  if (credencial.user.uid !== usuario.uid) {
    throw new Error('O login devolveu um usuário diferente do esperado. Nada foi feito.');
  }

  return { ambiente, projeto, uid: usuario.uid, email: usuario.email ?? '' };
};

/** Fecha as conexões abertas pelo SDK, para o processo poder terminar. */
export const encerrar = async () => {
  const { db, terminate } = await import('./sdk');
  await terminate(db);
};
