import * as DocumentPicker from 'expo-document-picker';
import * as FileSystem from 'expo-file-system/legacy';
import { useCallback, useEffect, useMemo, useState } from 'react';
import {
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
import { supabase } from '../lib/supabase';
import type { Delivery, DriverLocation, Profile } from '../types';
import { STATUS_LABELS } from '../types';
import { parseDeliveryCsv } from '../utils/csv';

type Props = { profile: Profile };

export default function OperatorScreen({ profile }: Props) {
  const [deliveries, setDeliveries] = useState<Delivery[]>([]);
  const [drivers, setDrivers] = useState<Profile[]>([]);
  const [locations, setLocations] = useState<DriverLocation[]>([]);
  const [selectedDriverId, setSelectedDriverId] = useState<string | null>(null);
  const [customerName, setCustomerName] = useState('');
  const [address, setAddress] = useState('');
  const [city, setCity] = useState('');
  const [phone, setPhone] = useState('');
  const [notes, setNotes] = useState('');
  const [loading, setLoading] = useState(true);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const loadData = useCallback(async () => {
    if (!supabase) return;
    const [deliveryResult, driverResult, locationResult] = await Promise.all([
      supabase.from('deliveries').select('*').order('route_order').order('created_at', {
        ascending: false,
      }),
      supabase
        .from('profiles')
        .select('id, full_name, email, role')
        .eq('role', 'driver')
        .order('full_name'),
      supabase.from('driver_locations').select('*'),
    ]);

    const queryError = deliveryResult.error ?? driverResult.error ?? locationResult.error;
    if (queryError) throw queryError;

    setDeliveries((deliveryResult.data ?? []) as Delivery[]);
    setDrivers((driverResult.data ?? []) as Profile[]);
    setLocations((locationResult.data ?? []) as DriverLocation[]);
  }, []);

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
      .channel(`operator-live-${profile.id}`)
      .on('postgres_changes', { event: '*', schema: 'public', table: 'deliveries' }, () => {
        if (active) void loadData().catch((loadError: Error) => setError(loadError.message));
      })
      .on(
        'postgres_changes',
        { event: '*', schema: 'public', table: 'driver_locations' },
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

  const counts = useMemo(
    () => ({
      total: deliveries.length,
      active: deliveries.filter((delivery) => delivery.status === 'in_transit').length,
      delivered: deliveries.filter((delivery) => delivery.status === 'delivered').length,
    }),
    [deliveries],
  );

  const createDelivery = async () => {
    if (!supabase) return;
    setError(null);
    if (!customerName.trim() || !address.trim() || !city.trim()) {
      setError('Preencha cliente, endereço e cidade.');
      return;
    }

    setBusy(true);
    try {
      const { error: insertError } = await supabase.from('deliveries').insert({
        customer_name: customerName.trim(),
        address: address.trim(),
        city: city.trim(),
        phone: phone.trim() || null,
        notes: notes.trim() || null,
        driver_id: selectedDriverId,
        created_by: profile.id,
        status: selectedDriverId ? 'assigned' : 'pending',
        route_order: deliveries.length + 1,
      });
      if (insertError) throw insertError;

      setCustomerName('');
      setAddress('');
      setCity('');
      setPhone('');
      setNotes('');
      await loadData();
    } catch (createError) {
      setError(createError instanceof Error ? createError.message : 'Erro ao criar entrega.');
    } finally {
      setBusy(false);
    }
  };

  const importCsv = async () => {
    if (!supabase) return;
    setError(null);
    setBusy(true);
    try {
      const selection = await DocumentPicker.getDocumentAsync({
        type: ['text/csv', 'text/comma-separated-values', '*/*'],
        copyToCacheDirectory: true,
        multiple: false,
      });
      if (selection.canceled) return;

      const content = await FileSystem.readAsStringAsync(selection.assets[0].uri);
      const rows = parseDeliveryCsv(content);
      if (rows.length > 500) {
        throw new Error('Importe até 500 entregas por arquivo.');
      }

      const { error: importError } = await supabase.from('deliveries').insert(
        rows.map((row) => ({
          customer_name: row.customerName,
          address: row.address,
          city: row.city,
          phone: row.phone,
          notes: row.notes,
          route_order: row.routeOrder,
          driver_id: selectedDriverId,
          created_by: profile.id,
          status: selectedDriverId ? 'assigned' : 'pending',
        })),
      );
      if (importError) throw importError;

      await loadData();
    } catch (importError) {
      setError(importError instanceof Error ? importError.message : 'Falha ao importar o CSV.');
    } finally {
      setBusy(false);
    }
  };

  const assignSelectedDriver = async (delivery: Delivery) => {
    if (!supabase || !selectedDriverId) {
      setError('Escolha um entregador antes de atribuir a entrega.');
      return;
    }

    setError(null);
    try {
      const { error: updateError } = await supabase
        .from('deliveries')
        .update({ driver_id: selectedDriverId, status: 'assigned' })
        .eq('id', delivery.id);
      if (updateError) throw updateError;
      await loadData();
    } catch (assignError) {
      setError(assignError instanceof Error ? assignError.message : 'Falha ao atribuir a entrega.');
    }
  };

  const signOut = async () => {
    if (!supabase) return;
    const { error: signOutError } = await supabase.auth.signOut();
    if (signOutError) setError(signOutError.message);
  };

  const selectedDriverName =
    drivers.find((driver) => driver.id === selectedDriverId)?.full_name ?? null;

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
            <Text style={styles.brand}>Rota Inteligente</Text>
            <Text style={styles.welcome}>Operação · {profile.full_name}</Text>
          </View>
          <Pressable onPress={() => void signOut()} style={styles.ghostButton}>
            <Text style={styles.ghostText}>Sair</Text>
          </Pressable>
        </View>

        <View style={styles.stats}>
          <Stat label="Entregas" value={counts.total} />
          <Stat label="Em rota" value={counts.active} />
          <Stat label="Concluídas" value={counts.delivered} />
        </View>

        <View style={styles.card}>
          <Text style={styles.sectionTitle}>Entregadores</Text>
          <Text style={styles.helper}>Selecione um para atribuir ou importar uma rota.</Text>
          <View style={styles.chips}>
            {drivers.length === 0 ? (
              <Text style={styles.muted}>Nenhum entregador cadastrado ainda.</Text>
            ) : (
              drivers.map((driver) => (
                <Pressable
                  key={driver.id}
                  onPress={() =>
                    setSelectedDriverId((current) => (current === driver.id ? null : driver.id))
                  }
                  style={[
                    styles.chip,
                    selectedDriverId === driver.id && styles.selectedChip,
                  ]}
                >
                  <Text
                    style={[
                      styles.chipText,
                      selectedDriverId === driver.id && styles.selectedChipText,
                    ]}
                  >
                    {driver.full_name}
                  </Text>
                </Pressable>
              ))
            )}
          </View>
        </View>

        <View style={styles.card}>
          <Text style={styles.sectionTitle}>Nova entrega</Text>
          <TextInput
            onChangeText={setCustomerName}
            placeholder="Nome do cliente *"
            style={styles.input}
            value={customerName}
          />
          <TextInput
            onChangeText={setAddress}
            placeholder="Endereço e número *"
            style={styles.input}
            value={address}
          />
          <TextInput
            onChangeText={setCity}
            placeholder="Cidade *"
            style={styles.input}
            value={city}
          />
          <TextInput
            keyboardType="phone-pad"
            onChangeText={setPhone}
            placeholder="Telefone"
            style={styles.input}
            value={phone}
          />
          <TextInput
            onChangeText={setNotes}
            placeholder="Complemento ou observações"
            style={styles.input}
            value={notes}
          />
          {selectedDriverName && (
            <Text style={styles.helper}>Será atribuída a {selectedDriverName}.</Text>
          )}
          <Pressable disabled={busy} onPress={() => void createDelivery()} style={styles.primary}>
            {busy ? <ActivityIndicator color="#FFFFFF" /> : <Text style={styles.primaryText}>Cadastrar entrega</Text>}
          </Pressable>
          <Pressable disabled={busy} onPress={() => void importCsv()} style={styles.secondary}>
            <Text style={styles.secondaryText}>Importar rota de arquivo CSV</Text>
          </Pressable>
          <Text style={styles.helper}>
            CSV: cliente, endereco, cidade; telefone, observacoes e ordem são opcionais. Até 500
            paradas por arquivo.
          </Text>
        </View>

        {error && <Text accessibilityRole="alert" style={styles.error}>{error}</Text>}

        <View style={styles.sectionHeader}>
          <Text style={styles.sectionTitle}>Entregas</Text>
          <Text style={styles.helper}>{deliveries.length} no sistema</Text>
        </View>
        {loading && deliveries.length === 0 ? (
          <ActivityIndicator color="#146C5A" />
        ) : deliveries.length === 0 ? (
          <Text style={styles.empty}>Cadastre uma entrega ou importe um CSV para começar.</Text>
        ) : (
          deliveries.map((delivery) => {
            const driver = drivers.find((item) => item.id === delivery.driver_id);
            const location = locations.find((item) => item.driver_id === delivery.driver_id);
            return (
              <View key={delivery.id} style={styles.deliveryCard}>
                <View style={styles.deliveryHeading}>
                  <View style={styles.flex}>
                    <Text style={styles.tracking}>{delivery.tracking_code}</Text>
                    <Text style={styles.customer}>{delivery.customer_name}</Text>
                  </View>
                  <Text style={styles.status}>{STATUS_LABELS[delivery.status]}</Text>
                </View>
                <Text style={styles.address}>{delivery.address}, {delivery.city}</Text>
                {delivery.phone && (
                  <Pressable onPress={() => void Linking.openURL(`tel:${delivery.phone}`)}>
                    <Text style={styles.link}>{delivery.phone}</Text>
                  </Pressable>
                )}
                <Text style={styles.helper}>
                  {driver ? `Entregador: ${driver.full_name}` : 'Sem entregador atribuído'}
                  {delivery.route_order > 0 ? ` · Parada ${delivery.route_order}` : ''}
                </Text>
                {location && (
                  <View style={styles.locationRow}>
                    <Text style={styles.locationText}>
                      GPS {location.latitude.toFixed(5)}, {location.longitude.toFixed(5)} ·{' '}
                      {new Date(location.updated_at).toLocaleTimeString('pt-BR', {
                        hour: '2-digit',
                        minute: '2-digit',
                      })}
                    </Text>
                    <Pressable
                      onPress={() =>
                        void Linking.openURL(
                          `https://maps.google.com/?q=${location.latitude},${location.longitude}`,
                        )
                      }
                    >
                      <Text style={styles.link}>Ver mapa</Text>
                    </Pressable>
                  </View>
                )}
                {delivery.status === 'pending' && selectedDriverId && (
                  <Pressable
                    onPress={() => void assignSelectedDriver(delivery)}
                    style={styles.assignButton}
                  >
                    <Text style={styles.assignText}>Atribuir a {selectedDriverName}</Text>
                  </Pressable>
                )}
              </View>
            );
          })
        )}
      </ScrollView>
    </SafeAreaView>
  );
}

function Stat({ label, value }: { label: string; value: number }) {
  return (
    <View style={styles.stat}>
      <Text style={styles.statValue}>{value}</Text>
      <Text style={styles.statLabel}>{label}</Text>
    </View>
  );
}

const styles = StyleSheet.create({
  safe: { flex: 1, backgroundColor: '#F4F7F5' },
  content: { padding: 18, paddingBottom: 36, gap: 14 },
  header: { alignItems: 'center', flexDirection: 'row', justifyContent: 'space-between' },
  brand: { color: '#146C5A', fontSize: 24, fontWeight: '800' },
  welcome: { color: '#5D6A64', fontSize: 14, marginTop: 3 },
  ghostButton: { padding: 10 },
  ghostText: { color: '#146C5A', fontSize: 14, fontWeight: '700' },
  stats: { flexDirection: 'row', gap: 8 },
  stat: { backgroundColor: '#FFFFFF', borderRadius: 12, flex: 1, padding: 12 },
  statValue: { color: '#18231F', fontSize: 21, fontWeight: '800' },
  statLabel: { color: '#66736D', fontSize: 12, marginTop: 3 },
  card: { backgroundColor: '#FFFFFF', borderRadius: 14, gap: 10, padding: 15 },
  sectionTitle: { color: '#18231F', fontSize: 18, fontWeight: '800' },
  helper: { color: '#69766F', fontSize: 13, lineHeight: 18 },
  muted: { color: '#69766F', fontSize: 14 },
  chips: { flexDirection: 'row', flexWrap: 'wrap', gap: 8 },
  chip: { backgroundColor: '#F3F6F4', borderColor: '#DDE6E1', borderRadius: 20, borderWidth: 1, paddingHorizontal: 12, paddingVertical: 8 },
  selectedChip: { backgroundColor: '#146C5A', borderColor: '#146C5A' },
  chipText: { color: '#34433C', fontSize: 13, fontWeight: '600' },
  selectedChipText: { color: '#FFFFFF' },
  input: {
    backgroundColor: '#F7F9F8',
    borderColor: '#DCE5E0',
    borderRadius: 9,
    borderWidth: 1,
    color: '#18231F',
    fontSize: 15,
    minHeight: 46,
    paddingHorizontal: 12,
  },
  primary: { alignItems: 'center', backgroundColor: '#146C5A', borderRadius: 9, justifyContent: 'center', minHeight: 46 },
  primaryText: { color: '#FFFFFF', fontSize: 15, fontWeight: '700' },
  secondary: { alignItems: 'center', backgroundColor: '#E8F3EF', borderRadius: 9, justifyContent: 'center', minHeight: 44 },
  secondaryText: { color: '#146C5A', fontSize: 15, fontWeight: '700' },
  error: { backgroundColor: '#FDECEC', borderRadius: 9, color: '#A22A2A', padding: 12 },
  sectionHeader: { alignItems: 'baseline', flexDirection: 'row', justifyContent: 'space-between' },
  empty: { color: '#69766F', fontSize: 14, paddingVertical: 8 },
  deliveryCard: { backgroundColor: '#FFFFFF', borderRadius: 13, gap: 7, padding: 14 },
  deliveryHeading: { alignItems: 'flex-start', flexDirection: 'row', gap: 8, justifyContent: 'space-between' },
  flex: { flex: 1 },
  tracking: { color: '#146C5A', fontSize: 12, fontWeight: '800' },
  customer: { color: '#18231F', fontSize: 16, fontWeight: '700', marginTop: 2 },
  status: { backgroundColor: '#E8F3EF', borderRadius: 14, color: '#146C5A', fontSize: 11, fontWeight: '700', overflow: 'hidden', paddingHorizontal: 9, paddingVertical: 5 },
  address: { color: '#34433C', fontSize: 14 },
  link: { color: '#146C5A', fontSize: 13, fontWeight: '700' },
  locationRow: { alignItems: 'center', flexDirection: 'row', justifyContent: 'space-between' },
  locationText: { color: '#34433C', flex: 1, fontSize: 12 },
  assignButton: { alignItems: 'center', backgroundColor: '#F3F6F4', borderRadius: 8, padding: 9 },
  assignText: { color: '#146C5A', fontSize: 13, fontWeight: '700' },
});
