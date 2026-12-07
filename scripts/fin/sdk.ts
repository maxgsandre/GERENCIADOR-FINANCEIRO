/**
 * Ponto único de acesso ao SDK cliente do Firebase para o comando `fin`.
 *
 * O pacote `firebase` publica uma versão CommonJS e outra ESM. src/lib/firebase
 * é carregado como CommonJS; um `await import('firebase/firestore')` direto
 * daqui traria a versão ESM — outra cópia do módulo, que não reconhece o banco
 * criado pela primeira ("Expected type 'Firestore$1'..."). Reexportar daqui,
 * com import estático, garante a mesma cópia em todo lugar.
 *
 * Importe este arquivo só depois de preparar process.env: src/lib/firebase lê a
 * configuração ao carregar.
 */
export { auth, db } from '../../src/lib/firebase';
export { connectAuthEmulator, signInWithCustomToken } from 'firebase/auth';
export { connectFirestoreEmulator, terminate } from 'firebase/firestore';
