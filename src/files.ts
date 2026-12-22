import * as Crypto from 'expo-crypto';
import * as Picker from 'expo-document-picker';
import { File, Paths } from 'expo-file-system';
import * as Sharing from 'expo-sharing';
import { StorageAccessFramework } from 'expo-file-system/legacy';
import { Platform } from 'react-native';
import { previewStatement, readEntries, type Mode } from './database';
import { maxBytes, parseStatement } from './statements';
import { readWorkspace } from './workspace';
import { listConsents } from './connections';

export async function prepare(mode: Mode, input: string, format: 'csv' | 'ofx', account: string) {
  if (new TextEncoder().encode(input).length > maxBytes) throw new Error('Limite de 512 KB por arquivo.');
  const statement = parseStatement(input, format);
  const digest = await Crypto.digestStringAsync(Crypto.CryptoDigestAlgorithm.SHA256, input);
  return previewStatement(mode, statement, digest, format, account);
}

export async function chooseStatement(mode: Mode, account: string) {
  const result = await Picker.getDocumentAsync({ copyToCacheDirectory: true });
  if (result.canceled) return;
  const asset = result.assets[0];
  const file = new File(asset.uri);
  try {
    if (!file.exists || file.size > maxBytes) throw new Error('Arquivo indisponível ou acima de 512 KB.');
    const extension = asset.name.split('.').pop()?.toLowerCase();
    if (extension !== 'csv' && extension !== 'ofx') throw new Error('Escolha um arquivo CSV ou OFX.');
    const input = new TextDecoder('utf-8', { fatal: true }).decode(await file.bytes());
    return await prepare(mode, input, extension, account);
  } finally {
    if (file.exists) file.delete();
  }
}

export async function exportData(mode: Mode) {
  const [entries, workspace] = await Promise.all([readEntries(mode), readWorkspace(mode)]);
  const consents = mode === 'demo' ? await listConsents() : [];
  const content = JSON.stringify({ version: 3, mode, entries, ...workspace, consents }, null, 2);
  const name = 'nitida-' + Crypto.randomUUID();
  if (Platform.OS === 'android') {
    const folder = await StorageAccessFramework.requestDirectoryPermissionsAsync();
    if (!folder.granted) return false;
    const uri = await StorageAccessFramework.createFileAsync(folder.directoryUri, name + '.json', 'application/json');
    try {
      await StorageAccessFramework.writeAsStringAsync(uri, content);
    } catch (error) {
      await StorageAccessFramework.deleteAsync(uri, { idempotent: true }).catch(() => {});
      throw error;
    }
    return true;
  }
  if (!(await Sharing.isAvailableAsync())) throw new Error('Compartilhamento indisponível.');
  const file = new File(Paths.cache, name + '.json');
  try {
    file.create();
    file.write(content);
    await Sharing.shareAsync(file.uri, { mimeType: 'application/json', UTI: 'public.json' });
  } finally {
    if (file.exists) file.delete();
  }
}
