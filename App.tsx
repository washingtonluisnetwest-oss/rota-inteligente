import { StatusBar } from 'expo-status-bar';
import { useEffect, useState } from 'react';
import { ActivityIndicator, SafeAreaView, StyleSheet, Text, View } from 'react-native';
import type { Session } from '@supabase/supabase-js';
import ConfigureServerScreen from './src/screens/ConfigureServerScreen';
import DriverScreen from './src/screens/DriverScreen';
import OperatorScreen from './src/screens/OperatorScreen';
import SignInScreen from './src/screens/SignInScreen';
import type { Profile } from './src/types';
import { initializeSupabase, supabase } from './src/lib/supabase';

export default function App() {
  const [session, setSession] = useState<Session | null>(null);
  const [profile, setProfile] = useState<Profile | null>(null);
  const [loading, setLoading] = useState(true);
  const [configured, setConfigured] = useState(false);
  const [configRevision, setConfigRevision] = useState(0);
  const [profileError, setProfileError] = useState<string | null>(null);

  const signOut = async () => {
    if (!supabase) return;
    try {
      const { error } = await supabase.auth.signOut();
      if (error) setProfileError(error.message);
    } catch (error) {
      setProfileError(error instanceof Error ? error.message : 'Não foi possível sair.');
    }
  };

  useEffect(() => {
    let subscription: { unsubscribe: () => void } | undefined;
    let active = true;

    void (async () => {
      try {
        await initializeSupabase();
        if (!active) return;
        if (!supabase) {
          setConfigured(false);
          return;
        }

        setConfigured(true);
        const client = supabase;
        const loadProfile = async (userId: string) => {
          const { data, error } = await client
            .from('profiles')
            .select('id, full_name, email, role')
            .eq('id', userId)
            .single();

          if (error) {
            setProfileError(error.message);
            setProfile(null);
            return;
          }

          setProfile(data as Profile);
          setProfileError(null);
        };

        const { data, error } = await client.auth.getSession();
        if (error) throw error;
        setSession(data.session);
        if (data.session) await loadProfile(data.session.user.id);

        const authState = client.auth.onAuthStateChange((_event, nextSession) => {
          setSession(nextSession);
          setProfile(null);
          setProfileError(null);
          if (nextSession) {
            void loadProfile(nextSession.user.id).catch((error: Error) =>
              setProfileError(error.message),
            );
          }
        });
        subscription = authState.data.subscription;
      } catch (error) {
        setProfileError(error instanceof Error ? error.message : 'Falha ao iniciar o app.');
      } finally {
        if (active) setLoading(false);
      }
    })();

    return () => {
      active = false;
      subscription?.unsubscribe();
    };
  }, [configRevision]);

  if (loading) {
    return (
      <SafeAreaView style={styles.centered}>
        <ActivityIndicator size="large" color="#146C5A" />
        <StatusBar style="dark" />
      </SafeAreaView>
    );
  }

  if (!configured || !supabase) {
    return (
      <ConfigureServerScreen
        initialError={profileError}
        onConfigured={() => {
          setConfigured(true);
          setProfileError(null);
          setLoading(true);
          setConfigRevision((revision) => revision + 1);
        }}
      />
    );
  }

  if (!session) {
    return <SignInScreen />;
  }

  if (!profile) {
    return (
      <SafeAreaView style={styles.centered}>
        <Text style={styles.brand}>Rota Inteligente</Text>
        <Text style={styles.message}>
          {profileError ??
            'Seu perfil ainda não está disponível. Confirme seu cadastro ou peça ao operador para habilitar sua conta.'}
        </Text>
        <Text style={styles.muted} onPress={() => void signOut()}>
          Sair da conta
        </Text>
        <StatusBar style="dark" />
      </SafeAreaView>
    );
  }

  return (
    <View style={styles.app}>
      {profile.role === 'operator' ? (
        <OperatorScreen profile={profile} />
      ) : (
        <DriverScreen profile={profile} />
      )}
      <StatusBar style="dark" />
    </View>
  );
}

const styles = StyleSheet.create({
  app: { flex: 1, backgroundColor: '#F4F7F5' },
  centered: {
    flex: 1,
    padding: 28,
    justifyContent: 'center',
    alignItems: 'center',
    backgroundColor: '#F4F7F5',
  },
  brand: { color: '#146C5A', fontSize: 26, fontWeight: '800', marginBottom: 14 },
  message: { color: '#394A44', fontSize: 15, lineHeight: 22, textAlign: 'center' },
  muted: { color: '#146C5A', fontSize: 15, fontWeight: '700', marginTop: 24 },
});
