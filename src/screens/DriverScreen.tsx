import { useCallback, useEffect, useState } from 'react';
import {
  Alert,
  ActivityIndicator,
  Linking,
  Pressable,
  RefreshControl,
  SafeAreaView,
  ScrollView,
  StyleSheet,
  Text,
  TextInput,
  View,
} from 'react-native';
import { isLocationSharing, startLocationSharing, stopLocationSharing } from '../lib/location';
import { supabase } from '../lib/supabase';
import type { Delivery, DriverLocation, Profile } from '../types';
import { STATUS_LABELS } from '../types';

type Props = { profile: Profile };

export default function DriverScreen({ profile }: Props) {
  const [deliveries, setDeliveries] = useState<Delivery[]>([]);
  const [location, setLocation] = useState<DriverLocation | null>(null);
  const [sharing, setSharing] = useState(false);
  const [failureNote, setFailureNote] = useState('');
  const [loading, setLoading] = useState(true);
  const [busyDeliveryId, setBusyDeliveryId] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);

  const loadData = useCallback(async () => {
    if (!supabase) return;
    const [deliveryResult, locationResult, trackingActive] = await Promise.all([
      supabase
        .from('deliveries')
        .select('*')
        .eq('driver_id', profile.id)
        .in('status', ['assigned', 'in_transit'])
        .order('route_order'),
      supabase.from('driver_locations').select('*').eq('driver_id', profile.id).maybeSingle(),
      isLocationSharing(),
    ]);
    const queryError = deliveryResult.error ?? locationResult.error;
    if (queryError) throw queryError;
    setDeliveries((deliveryResult.data ?? []) as Delivery[]);
    setLocation((locationResult.data ?? null) as DriverLocation | null);
    setSharing(trackingActive);
  }, [profile.id]);

  useEffect(() => {
    let active = true;
    const initialLoad = setTimeout(() => {
      void loadData()
        .catch((loadError: Error) => {
          if (active) setError(loadError.message);
        })
        .finally(() => {
          if (active) setLoading(false);
        });
    }, 0);

    if (!supabase) return () => {
      active = false;
    };

    const channel = supabase
      .channel(`driver-work-${profile.id}`)
      .on('postgres_changes', { event: '*', schema: 'public', table: 'deliveries' }, () => {
        if (active) void loadData().catch((loadError: Error) => setError(loadError.message));
      })
      .on(
        'postgres_changes',
        { event: '*', schema: 'public', table: 'driver_locations', filter: `driver_id=eq.${profile.id}` },
        () => {
          if (active) void loadData().catch((loadError: Error) => setError(loadError.message));
        },
      )
      .subscribe();

    return () => {
      active = false;
      clearTimeout(initialLoad);
      void supabase?.removeChannel(channel);
    };
  }, [loadData, profile.id]);

  const updateStatus = async (delivery: Delivery, status: 'in_transit' | 'delivered' | 'failed') => {
    if (!supabase) return;
    setError(null);
    if (status === 'failed' && !failureNote.trim()) {
      setError('Informe o motivo da tentativa sem sucesso.');
      return;
    }

    setBusyDeliveryId(delivery.id);
    try {
      if (status === 'in_transit') await startLocationSharing(delivery.id);

      const { error: statusError } = await supabase.rpc('update_delivery_status', {
        p_delivery_id: delivery.id,
        p_status: status,
        p_notes: status === 'failed' ? failureNote.trim() : null,
      });
      if (statusError) throw statusError;

      if (status === 'delivered' || status === 'failed') {
        await stopLocationSharing();
        setFailureNote('');
      }
      await loadData();
    } catch (updateError) {
      if (status === 'in_transit') {
        try {
          await stopLocationSharing();
        } catch (stopError) {
          setError(
            `${updateError instanceof Error ? updateError.message : 'Falha ao iniciar a entrega.'} O GPS também não foi desligado: ${stopError instanceof Error ? stopError.message : 'erro desconhecido'}`,
          );
          return;
        }
      }
      setError(updateError instanceof Error ? updateError.message : 'Não foi possível atualizar a entrega.');
    } finally {
      setBusyDeliveryId(null);
    }
  };

  const confirmStartDelivery = (delivery: Delivery) => {
    Alert.alert(
      'Compartilhar localização durante a entrega?',
      'O operador poderá ver a posição do aparelho enquanto esta entrega estiver em rota. O Android mantém uma notificação do serviço de localização. O compartilhamento para quando a entrega for concluída, registrada como tentativa sem sucesso ou quando você sair da conta.',
      [
        { text: 'Cancelar', style: 'cancel' },
        { text: 'Continuar', onPress: () => void updateStatus(delivery, 'in_transit') },
      ],
    );
  };

  const signOut = async () => {
    if (!supabase) return;
    try {
      await stopLocationSharing();
      const { error: signOutError } = await supabase.auth.signOut();
      if (signOutError) setError(signOutError.message);
    } catch (signOutError) {
      setError(signOutError instanceof Error ? signOutError.message : 'Não foi possível sair.');
    }
  };

  return (
    <SafeAreaView style={styles.safe}>
      <ScrollView
        contentContainerStyle={styles.content}
        refreshControl={
          <RefreshControl
            onRefresh={() => void loadData().catch((loadError: Error) => setError(loadError.message))}
            refreshing={loading}
            tintColor="#146C5A"
          />
        }
      >
        <View style={styles.header}>
          <View>
            <Text style={styles.brand}>Minhas entregas</Text>
            <Text style={styles.welcome}>Olá, {profile.full_name}</Text>
          </View>
          <Pressable onPress={() => void signOut()} style={styles.ghostButton}>
            <Text style={styles.ghostText}>Sair</Text>
          </Pressable>
        </View>

        {sharing && (
          <View style={styles.gpsBanner}>
            <View style={styles.gpsDot} />
            <Text style={styles.gpsText}>GPS compartilhado enquanto a rota está ativa</Text>
          </View>
        )}
        {location && (
          <Text style={styles.locationText}>
            Última localização enviada às{' '}
            {new Date(location.updated_at).toLocaleTimeString('pt-BR', {
              hour: '2-digit',
              minute: '2-digit',
            })}
          </Text>
        )}
        {error && <Text accessibilityRole="alert" style={styles.error}>{error}</Text>}

        {loading && deliveries.length === 0 ? (
          <ActivityIndicator color="#146C5A" />
        ) : deliveries.length === 0 ? (
          <View style={styles.emptyCard}>
            <Text style={styles.emptyTitle}>Tudo em dia</Text>
            <Text style={styles.emptyText}>As novas entregas atribuídas a você aparecerão aqui.</Text>
          </View>
        ) : (
          deliveries.map((delivery) => {
            const busy = busyDeliveryId === delivery.id;
            return (
              <View key={delivery.id} style={styles.card}>
                <View style={styles.row}>
                  <Text style={styles.tracking}>{delivery.tracking_code}</Text>
                  <Text style={styles.status}>{STATUS_LABELS[delivery.status]}</Text>
                </View>
                <Text style={styles.customer}>{delivery.customer_name}</Text>
                <Text style={styles.address}>{delivery.address}, {delivery.city}</Text>
                {delivery.phone && (
                  <Pressable
                    onPress={() => void Linking.openURL(`tel:${delivery.phone}`)}
                    style={styles.phoneButton}
                  >
                    <Text style={styles.phoneText}>Ligar para {delivery.phone}</Text>
                  </Pressable>
                )}
                {delivery.notes && <Text style={styles.notes}>Obs.: {delivery.notes}</Text>}
                <Pressable
                  onPress={() =>
                    void Linking.openURL(
                      `https://www.google.com/maps/dir/?api=1&destination=${encodeURIComponent(`${delivery.address}, ${delivery.city}`)}`,
                    )
                  }
                  style={styles.secondary}
                >
                  <Text style={styles.secondaryText}>Abrir endereço no Google Maps</Text>
                </Pressable>

                {delivery.status === 'assigned' ? (
                  <Pressable
                    disabled={busy}
                    onPress={() => confirmStartDelivery(delivery)}
                    style={styles.primary}
                  >
                    {busy ? <ActivityIndicator color="#FFFFFF" /> : <Text style={styles.primaryText}>Iniciar entrega e GPS</Text>}
                  </Pressable>
                ) : (
                  <View style={styles.finishActions}>
                    <Pressable
                      disabled={busy}
                      onPress={() => void updateStatus(delivery, 'delivered')}
                      style={styles.primary}
                    >
                      {busy ? <ActivityIndicator color="#FFFFFF" /> : <Text style={styles.primaryText}>Marcar como entregue</Text>}
                    </Pressable>
                    <TextInput
                      onChangeText={setFailureNote}
                      placeholder="Motivo se não foi possível entregar"
                      style={styles.input}
                      value={failureNote}
                    />
                    <Pressable
                      disabled={busy}
                      onPress={() => void updateStatus(delivery, 'failed')}
                      style={styles.failureButton}
                    >
                      <Text style={styles.failureText}>Registrar tentativa sem sucesso</Text>
                    </Pressable>
                  </View>
                )}
              </View>
            );
          })
        )}
      </ScrollView>
    </SafeAreaView>
  );
}

const styles = StyleSheet.create({
  safe: { flex: 1, backgroundColor: '#F4F7F5' },
  content: { padding: 18, paddingBottom: 34, gap: 14 },
  header: { alignItems: 'center', flexDirection: 'row', justifyContent: 'space-between' },
  brand: { color: '#146C5A', fontSize: 24, fontWeight: '800' },
  welcome: { color: '#5D6A64', fontSize: 14, marginTop: 3 },
  ghostButton: { padding: 10 },
  ghostText: { color: '#146C5A', fontSize: 14, fontWeight: '700' },
  gpsBanner: { alignItems: 'center', backgroundColor: '#E8F3EF', borderRadius: 10, flexDirection: 'row', gap: 8, padding: 12 },
  gpsDot: { backgroundColor: '#146C5A', borderRadius: 5, height: 10, width: 10 },
  gpsText: { color: '#146C5A', flex: 1, fontSize: 13, fontWeight: '700' },
  locationText: { color: '#69766F', fontSize: 12 },
  error: { backgroundColor: '#FDECEC', borderRadius: 9, color: '#A22A2A', padding: 12 },
  emptyCard: { alignItems: 'center', backgroundColor: '#FFFFFF', borderRadius: 14, padding: 26 },
  emptyTitle: { color: '#18231F', fontSize: 18, fontWeight: '800' },
  emptyText: { color: '#69766F', fontSize: 14, lineHeight: 21, marginTop: 6, textAlign: 'center' },
  card: { backgroundColor: '#FFFFFF', borderRadius: 14, gap: 10, padding: 15 },
  row: { alignItems: 'center', flexDirection: 'row', justifyContent: 'space-between' },
  tracking: { color: '#146C5A', fontSize: 12, fontWeight: '800' },
  status: { backgroundColor: '#E8F3EF', borderRadius: 14, color: '#146C5A', fontSize: 11, fontWeight: '700', overflow: 'hidden', paddingHorizontal: 9, paddingVertical: 5 },
  customer: { color: '#18231F', fontSize: 18, fontWeight: '800' },
  address: { color: '#34433C', fontSize: 15, lineHeight: 21 },
  phoneButton: { alignSelf: 'flex-start', paddingVertical: 3 },
  phoneText: { color: '#146C5A', fontSize: 14, fontWeight: '700' },
  notes: { color: '#69766F', fontSize: 13 },
  secondary: { alignItems: 'center', backgroundColor: '#E8F3EF', borderRadius: 9, justifyContent: 'center', minHeight: 44 },
  secondaryText: { color: '#146C5A', fontSize: 14, fontWeight: '700' },
  primary: { alignItems: 'center', backgroundColor: '#146C5A', borderRadius: 9, justifyContent: 'center', minHeight: 48, paddingHorizontal: 10 },
  primaryText: { color: '#FFFFFF', fontSize: 14, fontWeight: '700' },
  finishActions: { gap: 9 },
  input: { backgroundColor: '#F7F9F8', borderColor: '#DCE5E0', borderRadius: 9, borderWidth: 1, color: '#18231F', fontSize: 14, minHeight: 44, paddingHorizontal: 12 },
  failureButton: { alignItems: 'center', backgroundColor: '#FDECEC', borderRadius: 9, justifyContent: 'center', minHeight: 44 },
  failureText: { color: '#A22A2A', fontSize: 14, fontWeight: '700' },
});
