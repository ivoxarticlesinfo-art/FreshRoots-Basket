import { createClient } from '@supabase/supabase-js'

export type StoreRecord = {
  id: string
  name: string
  slug: string
  business_type: 'farm' | 'retail' | 'wholesaler'
  description: string
  location: string
  region: string
  delivery_areas: string[]
  logo_url: string | null
  is_verified: boolean
  is_active: boolean
  created_at: string
  updated_at: string
}

export type ProductRecord = {
  id: string
  store_id: string
  name: string
  aliases: string[]
  category: string
  price: number
  unit: string
  stock: number
  image_url: string | null
  is_organic: boolean
  is_active: boolean
  created_at: string
  updated_at: string
}

export type CategoryRecord = {
  name: string
  is_active: boolean
  sort_order: number
  created_at: string
  updated_at: string
}

export type PromotionRecord = {
  id: string
  title: string
  description: string
  image_url: string | null
  starts_at: string | null
  ends_at: string | null
  is_active: boolean
  created_at: string
  updated_at: string
}

export type OrderStatus = 'new' | 'confirmed' | 'packing' | 'ready' | 'out_for_delivery' | 'delivered' | 'cancelled'
export type PaymentStatus = 'pending' | 'paid' | 'failed' | 'refunded'

export type OrderRecord = {
  id: string
  order_number: string
  customer_id: string | null
  customer_name: string
  customer_email: string
  customer_phone: string
  delivery_address: string
  region: string
  notes: string
  status: OrderStatus
  payment_status: PaymentStatus
  subtotal: number
  delivery_fee: number
  total: number
  created_at: string
  updated_at: string
}

export type OrderItemRecord = {
  id: string
  order_id: string
  product_id: string | null
  product_name: string
  quantity: number
  unit: string
  unit_price: number
  line_total: number
  created_at: string
}

export type ProfileRecord = {
  id: string
  email: string | null
  display_name: string | null
  role: 'shopper' | 'vendor' | 'rider' | 'admin'
  created_at: string
}

type Table<Row, Insert, Update> = {
  Row: Row
  Insert: Insert
  Update: Update
  Relationships: []
}

interface Database {
  public: {
    Tables: {
      profiles: Table<
        ProfileRecord,
        Omit<ProfileRecord, 'created_at'>,
        Partial<Omit<ProfileRecord, 'id' | 'created_at'>>
      >
      stores: Table<
        StoreRecord,
        Omit<StoreRecord, 'id' | 'created_at' | 'updated_at'>,
        Partial<Omit<StoreRecord, 'id' | 'created_at' | 'updated_at'>>
      >
      products: Table<
        ProductRecord,
        Omit<ProductRecord, 'id' | 'created_at' | 'updated_at'>,
        Partial<Omit<ProductRecord, 'id' | 'created_at' | 'updated_at'>>
      >
      categories: Table<
        CategoryRecord,
        Omit<CategoryRecord, 'created_at' | 'updated_at'>,
        Partial<Omit<CategoryRecord, 'created_at' | 'updated_at'>>
      >
      promotions: Table<
        PromotionRecord,
        Omit<PromotionRecord, 'id' | 'created_at' | 'updated_at'>,
        Partial<Omit<PromotionRecord, 'id' | 'created_at' | 'updated_at'>>
      >
      orders: Table<
        OrderRecord,
        Omit<OrderRecord, 'id' | 'order_number' | 'created_at' | 'updated_at'>,
        Partial<Omit<OrderRecord, 'id' | 'order_number' | 'created_at' | 'updated_at'>>
      >
      order_items: Table<
        OrderItemRecord,
        Omit<OrderItemRecord, 'id' | 'created_at'>,
        Partial<Omit<OrderItemRecord, 'id' | 'created_at'>>
      >
    }
    Views: { [_ in never]: never }
    Functions: { [_ in never]: never }
    Enums: { [_ in never]: never }
    CompositeTypes: { [_ in never]: never }
  }
}

const supabaseUrl = import.meta.env.VITE_SUPABASE_URL?.trim()
const supabaseAnonKey = import.meta.env.VITE_SUPABASE_ANON_KEY?.trim()

export const supabaseConfigured = Boolean(supabaseUrl && supabaseAnonKey)
export const supabase = supabaseConfigured
  ? createClient<Database>(supabaseUrl!, supabaseAnonKey!, {
    auth: {
      autoRefreshToken: true,
      detectSessionInUrl: true,
      persistSession: true,
    },
  })
  : null
