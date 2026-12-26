import { useState } from 'react';
import {
  ActivityIndicator,
  KeyboardAvoidingView,
  Platform,
  Pressable,
  SafeAreaView,
  StyleSheet,
  Text,
  TextInput,
  View,
} from 'react-native';
import { supabase } from '../lib/supabase';

export default function SignInScreen() {
  const [creatingAccount, setCreatingAccount] = useState(false);
  const [name, setName] = useState('');
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  const submit = async () => {
    if (!supabase) return;
    setError(null);
    setNotice(null);
    setBusy(true);

    try {
      if (creatingAccount) {
        if (!name.trim()) throw new Error('Informe seu nome.');
        if (password.length < 8) throw new Error('A senha precisa ter pelo menos 8 caracteres.');
        const { data, error: signUpError } = await supabase.auth.signUp({
          email: email.trim(),
          password,
          options: { data: { full_name: name.trim() } },
        });
        if (signUpError) throw signUpError;
        if (!data.session) {
          setNotice('Cadastro criado. Verifique seu e-mail para confirmar a conta e depois entre.');
        }
      } else {
        const { error: signInError } = await supabase.auth.signInWithPassword({
          email: email.trim(),
          password,
        });
        if (signInError) throw signInError;
      }
    } catch (submitError) {
      setError(
        submitError instanceof Error ? submitError.message : 'Não foi possível concluir o acesso.',
      );
    } finally {
      setBusy(false);
    }
  };

  return (
    <SafeAreaView style={styles.safe}>
      <KeyboardAvoidingView
        behavior={Platform.OS === 'ios' ? 'padding' : undefined}
        style={styles.container}
      >
        <View style={styles.card}>
          <Text style={styles.brand}>Rota Inteligente</Text>
          <Text style={styles.subtitle}>Entregas organizadas, do início ao destino.</Text>
          {creatingAccount && (
            <TextInput
              autoCapitalize="words"
              onChangeText={setName}
              placeholder="Seu nome"
              style={styles.input}
              value={name}
            />
          )}
          <TextInput
            autoCapitalize="none"
            autoComplete="email"
            keyboardType="email-address"
            onChangeText={setEmail}
            placeholder="E-mail"
            style={styles.input}
            value={email}
          />
          <TextInput
            autoComplete={creatingAccount ? 'new-password' : 'current-password'}
            onChangeText={setPassword}
            placeholder="Senha"
            secureTextEntry
            style={styles.input}
            value={password}
          />
          {error && <Text style={styles.error}>{error}</Text>}
          {notice && <Text style={styles.notice}>{notice}</Text>}
          <Pressable disabled={busy} onPress={() => void submit()} style={styles.primary}>
            {busy ? (
              <ActivityIndicator color="#FFFFFF" />
            ) : (
              <Text style={styles.primaryText}>{creatingAccount ? 'Criar conta' : 'Entrar'}</Text>
            )}
          </Pressable>
          <Pressable
            onPress={() => {
              setCreatingAccount((current) => !current);
              setError(null);
              setNotice(null);
            }}
            style={styles.switch}
          >
            <Text style={styles.switchText}>
              {creatingAccount ? 'Já tenho uma conta' : 'Criar conta de entregador'}
            </Text>
          </Pressable>
        </View>
      </KeyboardAvoidingView>
    </SafeAreaView>
  );
}

const styles = StyleSheet.create({
  safe: { flex: 1, backgroundColor: '#F4F7F5' },
  container: { flex: 1, justifyContent: 'center', padding: 22 },
  card: { backgroundColor: '#FFFFFF', borderRadius: 18, padding: 22, gap: 12 },
  brand: { color: '#146C5A', fontSize: 27, fontWeight: '800' },
  subtitle: { color: '#5D6A64', fontSize: 15, marginBottom: 8 },
  input: {
    backgroundColor: '#F7F9F8',
    borderColor: '#DCE5E0',
    borderRadius: 10,
    borderWidth: 1,
    color: '#18231F',
    fontSize: 16,
    minHeight: 50,
    paddingHorizontal: 14,
  },
  primary: {
    alignItems: 'center',
    backgroundColor: '#146C5A',
    borderRadius: 10,
    justifyContent: 'center',
    minHeight: 50,
  },
  primaryText: { color: '#FFFFFF', fontSize: 16, fontWeight: '700' },
  switch: { alignItems: 'center', paddingVertical: 8 },
  switchText: { color: '#146C5A', fontSize: 15, fontWeight: '700' },
  error: { color: '#A22A2A', fontSize: 14 },
  notice: { color: '#146C5A', fontSize: 14 },
});
