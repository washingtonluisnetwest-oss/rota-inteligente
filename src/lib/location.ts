import AsyncStorage from '@react-native-async-storage/async-storage';
import * as Location from 'expo-location';
import * as TaskManager from 'expo-task-manager';
import { initializeSupabase, supabase } from './supabase';

const LOCATION_TASK = 'rota-inteligente-background-location';
const ACTIVE_DELIVERY_KEY = 'active-delivery-id';

type LocationTaskData = {
  locations?: Location.LocationObject[];
};

TaskManager.defineTask<LocationTaskData>(LOCATION_TASK, async ({ data, error }) => {
  if (error) {
    console.error('Falha ao receber localização em segundo plano:', error.message);
    return;
  }

  const locations = data?.locations;
  const location = locations?.[locations.length - 1];
  const deliveryId = await AsyncStorage.getItem(ACTIVE_DELIVERY_KEY);
  if (!location || !deliveryId) return;

  await initializeSupabase();
  if (!supabase) return;

  const {
    data: { session },
    error: sessionError,
  } = await supabase.auth.getSession();
  if (sessionError) {
    console.error('Falha ao recuperar sessão para enviar localização:', sessionError.message);
    return;
  }
  if (!session) return;

  const { error: saveError } = await supabase.from('driver_locations').upsert({
    driver_id: session.user.id,
    delivery_id: deliveryId,
    latitude: location.coords.latitude,
    longitude: location.coords.longitude,
    accuracy: location.coords.accuracy,
    updated_at: new Date(location.timestamp).toISOString(),
  });

  if (saveError) {
    console.error('Falha ao enviar localização:', saveError.message);
  }
});

export async function startLocationSharing(deliveryId: string): Promise<void> {
  await initializeSupabase();
  if (!supabase) {
    throw new Error('Configure o Supabase antes de iniciar o rastreamento.');
  }

  const foreground = await Location.requestForegroundPermissionsAsync();
  if (!foreground.granted) {
    throw new Error('Permita o acesso à localização para iniciar a rota.');
  }

  const background = await Location.requestBackgroundPermissionsAsync();
  if (!background.granted) {
    throw new Error(
      'Permita a localização em segundo plano nas configurações do Android para compartilhar o GPS com a tela bloqueada.',
    );
  }

  await AsyncStorage.setItem(ACTIVE_DELIVERY_KEY, deliveryId);
  const alreadyRunning = await Location.hasStartedLocationUpdatesAsync(LOCATION_TASK);
  if (alreadyRunning) {
    await Location.stopLocationUpdatesAsync(LOCATION_TASK);
  }

  await Location.startLocationUpdatesAsync(LOCATION_TASK, {
    accuracy: Location.Accuracy.Balanced,
    timeInterval: 15000,
    distanceInterval: 40,
    foregroundService: {
      notificationTitle: 'Rota Inteligente',
      notificationBody: 'Localização compartilhada durante a entrega ativa.',
      notificationColor: '#146C5A',
      killServiceOnDestroy: false,
    },
  });
}

export async function stopLocationSharing(): Promise<void> {
  if (await Location.hasStartedLocationUpdatesAsync(LOCATION_TASK)) {
    await Location.stopLocationUpdatesAsync(LOCATION_TASK);
  }
  await AsyncStorage.removeItem(ACTIVE_DELIVERY_KEY);
}

export async function isLocationSharing(): Promise<boolean> {
  return Location.hasStartedLocationUpdatesAsync(LOCATION_TASK);
}
