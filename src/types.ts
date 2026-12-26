export type UserRole = 'operator' | 'driver';

export type DeliveryStatus =
  | 'pending'
  | 'assigned'
  | 'in_transit'
  | 'delivered'
  | 'failed';

export type Profile = {
  id: string;
  full_name: string;
  email: string;
  role: UserRole;
};

export type Delivery = {
  id: string;
  tracking_code: string;
  customer_name: string;
  phone: string | null;
  address: string;
  city: string;
  notes: string | null;
  status: DeliveryStatus;
  route_order: number;
  driver_id: string | null;
  created_at: string;
};

export type DriverLocation = {
  driver_id: string;
  delivery_id: string | null;
  latitude: number;
  longitude: number;
  accuracy: number | null;
  updated_at: string;
};

export const STATUS_LABELS: Record<DeliveryStatus, string> = {
  pending: 'Aguardando entregador',
  assigned: 'Atribuída',
  in_transit: 'Em rota',
  delivered: 'Entregue',
  failed: 'Não entregue',
};
