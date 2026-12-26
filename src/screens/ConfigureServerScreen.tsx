import { useState } from 'react';
import {
  ActivityIndicator,
  Pressable,
  SafeAreaView,
  StyleSheet,
  Text,
  TextInput,
  View,
} from 'react-native';
import { configureSupabase } from '../lib/supabase';

type Props = {
  initialError?: string | null;
  onConfigured: () => void;
};

export default function ConfigureServerScreen({ initialError, onConfigured }: Props) {
  const [url, setUrl] = useState('');
  const [anonKey, setAnonKey] = useState('');
  const [error, setError] = useState<string | null>(initialError ?? null);
  const [busy, setBusy] = useState(false);

  const save = async () => {
    setBusy(true);
    setError(null);
    try {
      await configureSupabase(url, anonKey);
      onConfigured();
    } catch (saveError) {
      setError(saveError instanceof Error ? saveError.message : 'Não foi possível salvar.');
    } finally {
      setBusy(false);
    }
  };

  return (
    <SafeAreaView style={styles.safe}>
      <View style={styles.card}>
        <Text style={styles.brand}>Rota Inteligente</Text>
        <Text style={styles.title}>Conectar operação</Text>
        <Text style={styles.description}>
          Informe a URL e a chave pública do projeto Supabase preparado para esta operação.
          A chave fica salva neste aparelho.
        </Text>
        <TextInput
          autoCapitalize="none"
          autoCorrect={false}
          keyboardType="url"
          onChangeText={setUrl}
          placeholder="https://seu-projeto.supabase.co"
          style={styles.input}
          value={url}
        />
        <TextInput
          autoCapitalize="none"
          autoCorrect={false}
          onChangeText={setAnonKey}
          placeholder="Chave pública anon/publishable"
          style={[styles.input, styles.keyInput]}
          value={anonKey}
        />
        <Text style={styles.warning}>
          Não use a chave secreta `service_role` neste app. Ela dá acesso administrativo ao banco.
        </Text>
        {error && <Text accessibilityRole="alert" style={styles.error}>{error}</Text>}
        <Pressable disabled={busy} onPress={() => void save()} style={styles.primary}>
          {busy ? <ActivityIndicator color="#FFFFFF" /> : <Text style={styles.primaryText}>Conectar</Text>}
        </Pressable>
      </View>
    </SafeAreaView>
  );
}

const styles = StyleSheet.create({
  safe: { backgroundColor: '#F4F7F5', flex: 1, justifyContent: 'center', padding: 20 },
  card: { backgroundColor: '#FFFFFF', borderRadius: 16, gap: 12, padding: 20 },
  brand: { color: '#146C5A', fontSize: 24, fontWeight: '800' },
  title: { color: '#18231F', fontSize: 19, fontWeight: '700' },
  description: { color: '#5D6A64', fontSize: 14, lineHeight: 21 },
  input: { backgroundColor: '#F7F9F8', borderColor: '#DCE5E0', borderRadius: 9, borderWidth: 1, color: '#18231F', fontSize: 14, minHeight: 48, paddingHorizontal: 12 },
  keyInput: { minHeight: 76, textAlignVertical: 'top', paddingTop: 12 },
  warning: { color: '#9A5E00', fontSize: 12, lineHeight: 18 },
  error: { color: '#A22A2A', fontSize: 14 },
  primary: { alignItems: 'center', backgroundColor: '#146C5A', borderRadius: 9, justifyContent: 'center', minHeight: 48 },
  primaryText: { color: '#FFFFFF', fontSize: 15, fontWeight: '700' },
});
