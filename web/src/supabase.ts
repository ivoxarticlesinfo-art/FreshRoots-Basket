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
        { id: string; role: 'shopper' | 'vendor' | 'rider' | 'admin'; created_at: string },
        { id: string; role?: 'shopper' | 'vendor' | 'rider' | 'admin'; created_at?: string },
        { role?: 'shopper' | 'vendor' | 'rider' | 'admin' }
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
