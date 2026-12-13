import { useEffect, useState, type FormEvent } from 'react'
import {
  Check, LayoutDashboard, LogOut, Package, Plus, ShoppingBasket,
  Store, Tags, TicketPercent, Upload, Users,
} from 'lucide-react'
import type { Session } from '@supabase/supabase-js'
import {
  supabase, supabaseConfigured, type CategoryRecord, type OrderItemRecord, type OrderRecord, type OrderStatus,
  type ProductRecord, type ProfileRecord, type PromotionRecord, type StoreRecord,
} from './supabase'

const adminTabs = [
  { label: 'Overview', icon: LayoutDashboard },
  { label: 'Products', icon: ShoppingBasket },
  { label: 'Categories', icon: Tags },
  { label: 'Vendors', icon: Store },
  { label: 'Promotions', icon: TicketPercent },
  { label: 'Orders', icon: Package },
  { label: 'Customers', icon: Users },
]

const orderStatuses: OrderStatus[] = ['new', 'confirmed', 'packing', 'ready', 'out_for_delivery', 'delivered', 'cancelled']

interface AdminConsoleProps {
  tab: string
}

interface StoreForm {
  name: string
  slug: string
  business_type: StoreRecord['business_type']
  description: string
  location: string
  region: string
  delivery_areas: string
  is_verified: boolean
}

interface ProductForm {
  store_id: string
  name: string
  aliases: string
  category: string
  price: string
  unit: string
  stock: string
  image_url: string
  is_organic: boolean
}

interface CategoryForm {
  name: string
  sort_order: string
}

interface PromotionForm {
  title: string
  description: string
  image_url: string
  starts_at: string
  ends_at: string
  is_active: boolean
}

const emptyStore: StoreForm = {
  name: '',
  slug: '',
  business_type: 'farm',
  description: '',
  location: '',
  region: 'Accra',
  delivery_areas: '',
  is_verified: false,
}

const emptyProduct: ProductForm = {
  store_id: '',
  name: '',
  aliases: '',
  category: 'Leafy Greens',
  price: '',
  unit: 'bunch',
  stock: '0',
  image_url: '',
  is_organic: false,
}

const emptyCategory: CategoryForm = { name: '', sort_order: '0' }
const emptyPromotion: PromotionForm = { title: '', description: '', image_url: '', starts_at: '', ends_at: '', is_active: true }

export function AdminConsole({ tab }: AdminConsoleProps) {
  const [activeTab, setActiveTab] = useState(tab)
  const [session, setSession] = useState<Session | null>(null)
  const [checkingSession, setCheckingSession] = useState(supabaseConfigured)
  const [profileResult, setProfileResult] = useState<{ userId: string; role: string | null } | null>(null)
  const [error, setError] = useState('')
  const role = session && profileResult?.userId === session.user.id ? profileResult.role : null
  const checkingRole = Boolean(session && profileResult?.userId !== session.user.id)
  const signOut = async () => {
    if (!supabase) return
    const { error: signOutError } = await supabase.auth.signOut()
    if (signOutError) setError(`Could not sign out: ${signOutError.message}`)
  }

  useEffect(() => {
    const client = supabase
    if (!client) return

    let active = true
    const loadSession = async () => {
      const { data, error: sessionError } = await client.auth.getSession()
      if (!active) return
      if (sessionError) setError(`Could not restore sign-in: ${sessionError.message}`)
      setSession(data.session)
      setCheckingSession(false)
    }
    const { data: { subscription } } = client.auth.onAuthStateChange((_event, nextSession) => {
      setSession(nextSession)
      setError('')
    })
    void loadSession()

    return () => {
      active = false
      subscription.unsubscribe()
    }
  }, [])

  useEffect(() => {
    const client = supabase
    if (!client || !session) return

    let active = true
    const loadRole = async () => {
      const { data, error: profileError } = await client
        .from('profiles')
        .select('role')
        .eq('id', session.user.id)
        .maybeSingle()
      if (!active) return
      if (profileError) {
        setError(`Could not verify admin access: ${profileError.message}`)
        setProfileResult({ userId: session.user.id, role: null })
      } else {
        setProfileResult({ userId: session.user.id, role: data?.role ?? null })
      }
    }
    void loadRole()
    return () => { active = false }
  }, [session])

  if (!supabaseConfigured || !supabase) {
    return (
      <section className="dashboard-card backend-setup">
        <h2>Connect your admin backend</h2>
        <p>Set the Supabase project URL and publishable anon key in your local environment or Netlify site variables, then run the database setup.</p>
        <code>VITE_SUPABASE_URL</code>
        <code>VITE_SUPABASE_ANON_KEY</code>
        <p>Follow the Supabase setup guide in the README. No admin credentials or database service key belong in the browser.</p>
      </section>
    )
  }

  if (checkingSession || checkingRole) {
    return <div className="dashboard-card"><p>Checking secure admin access…</p></div>
  }

  if (!session) {
    return <AdminLogin error={error} setError={setError} />
  }

  if (role !== 'admin') {
    return (
      <section className="dashboard-card backend-setup">
        <h2>Admin access required</h2>
        <p>This account is signed in, but it does not have the administrator role.</p>
        {error && <p className="form-error">{error}</p>}
        <button className="secondary-button" onClick={() => void signOut()}><LogOut size={17} /> Sign out</button>
      </section>
    )
  }

  return (
    <div className="admin-console">
      <header className="admin-console-header">
        <div><h1>FreshRoots Admin</h1><p>Manage your storefront securely.</p></div>
        <a className="secondary-button" href="/">View storefront</a>
      </header>
      <nav className="admin-tabs" aria-label="Admin sections">
        {adminTabs.map(({ label, icon: Icon }) => (
          <button key={label} className={activeTab === label ? 'active' : ''} aria-current={activeTab === label ? 'page' : undefined} onClick={() => setActiveTab(label)}>
            <Icon size={17} /> {label}
          </button>
        ))}
      </nav>
      <AdminDataWorkspace tab={activeTab} userId={session.user.id} onSignOut={() => void signOut()} />
    </div>
  )
}

function AdminLogin(props: { error: string; setError: (message: string) => void }) {
  const [email, setEmail] = useState('')
  const [password, setPassword] = useState('')
  const [busy, setBusy] = useState(false)

  const submit = async (event: FormEvent) => {
    event.preventDefault()
    const client = supabase
    if (!client) return
    props.setError('')
    setBusy(true)
    const { error } = await client.auth.signInWithPassword({ email: email.trim(), password })
    setBusy(false)
    if (error) props.setError(`Sign-in failed: ${error.message}`)
  }

  return (
    <section className="dashboard-card admin-login">
      <h2>FreshRoots administrator</h2>
      <p>Sign in with the admin account configured in Supabase.</p>
      {props.error && <p className="form-error" role="alert">{props.error}</p>}
      <form onSubmit={submit}>
        <label>Email<input type="email" autoComplete="username" required value={email} onChange={(event) => setEmail(event.target.value)} /></label>
        <label>Password<input type="password" autoComplete="current-password" required value={password} onChange={(event) => setPassword(event.target.value)} /></label>
        <button className="primary-button" disabled={busy}>{busy ? 'Signing in…' : 'Sign in to admin'}</button>
      </form>
    </section>
  )
}

function AdminDataWorkspace(props: { tab: string; userId: string; onSignOut: () => void }) {
  const [stores, setStores] = useState<StoreRecord[]>([])
  const [products, setProducts] = useState<ProductRecord[]>([])
  const [categories, setCategories] = useState<CategoryRecord[]>([])
  const [promotions, setPromotions] = useState<PromotionRecord[]>([])
  const [orders, setOrders] = useState<OrderRecord[]>([])
  const [orderItems, setOrderItems] = useState<OrderItemRecord[]>([])
  const [customers, setCustomers] = useState<ProfileRecord[]>([])
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState('')
  const [notice, setNotice] = useState('')
  const [editingStore, setEditingStore] = useState<string | null>(null)
  const [editingProduct, setEditingProduct] = useState<string | null>(null)
  const [editingCategory, setEditingCategory] = useState<string | null>(null)
  const [editingPromotion, setEditingPromotion] = useState<string | null>(null)
  const [storeForm, setStoreForm] = useState<StoreForm>(emptyStore)
  const [productForm, setProductForm] = useState<ProductForm>(emptyProduct)
  const [categoryForm, setCategoryForm] = useState<CategoryForm>(emptyCategory)
  const [promotionForm, setPromotionForm] = useState<PromotionForm>(emptyPromotion)
  const [uploading, setUploading] = useState(false)

  const refresh = async () => {
    if (!supabase) return
    const [storeResponse, productResponse, categoryResponse, promotionResponse, orderResponse, itemResponse, customerResponse] = await Promise.all([
      supabase.from('stores').select('*').order('created_at', { ascending: false }),
      supabase.from('products').select('*').order('created_at', { ascending: false }),
      supabase.from('categories').select('*').order('sort_order', { ascending: true }),
      supabase.from('promotions').select('*').order('created_at', { ascending: false }),
      supabase.from('orders').select('*').order('created_at', { ascending: false }),
      supabase.from('order_items').select('*').order('created_at', { ascending: true }),
      supabase.from('profiles').select('*').eq('role', 'shopper').order('created_at', { ascending: false }),
    ])
    const firstError = storeResponse.error
      || productResponse.error
      || categoryResponse.error
      || promotionResponse.error
      || orderResponse.error
      || itemResponse.error
      || customerResponse.error
    if (firstError) {
      setError(`Could not load admin data: ${firstError.message}`)
      return
    }
    setError('')
    setStores(storeResponse.data || [])
    setProducts(productResponse.data || [])
    setCategories(categoryResponse.data || [])
    setPromotions(promotionResponse.data || [])
    setOrders(orderResponse.data || [])
    setOrderItems(itemResponse.data || [])
    setCustomers(customerResponse.data || [])
  }

  useEffect(() => {
    let active = true
    const loadCatalogue = async () => {
      await refresh()
      if (active) setLoading(false)
    }
    void loadCatalogue()
    return () => { active = false }
  }, [])

  const saveStore = async (event: FormEvent) => {
    event.preventDefault()
    if (!supabase) return
    setError('')
    setNotice('')
    const payload = {
      ...storeForm,
      delivery_areas: storeForm.delivery_areas.split(',').map((area) => area.trim()).filter(Boolean),
      logo_url: null,
      is_active: stores.find((store) => store.id === editingStore)?.is_active ?? true,
    }
    const response = editingStore
      ? await supabase.from('stores').update(payload).eq('id', editingStore)
      : await supabase.from('stores').insert(payload)
    if (response.error) {
      setError(`Store could not be saved: ${response.error.message}`)
      return
    }
    setStoreForm(emptyStore)
    setEditingStore(null)
    setNotice(editingStore ? 'Store changes saved.' : 'Store created.')
    await refresh()
  }

  const editStore = (store: StoreRecord) => {
    setEditingStore(store.id)
    setStoreForm({
      name: store.name,
      slug: store.slug,
      business_type: store.business_type,
      description: store.description,
      location: store.location,
      region: store.region,
      delivery_areas: store.delivery_areas.join(', '),
      is_verified: store.is_verified,
    })
  }

  const toggleStore = async (store: StoreRecord) => {
    if (!supabase) return
    const { error: updateError } = await supabase.from('stores').update({ is_active: !store.is_active }).eq('id', store.id)
    if (updateError) setError(`Store status could not be changed: ${updateError.message}`)
    else await refresh()
  }

  const saveProduct = async (event: FormEvent) => {
    event.preventDefault()
    if (!supabase) return
    setError('')
    setNotice('')
    const payload = {
      store_id: productForm.store_id,
      name: productForm.name.trim(),
      aliases: productForm.aliases.split(',').map((alias) => alias.trim()).filter(Boolean),
      category: productForm.category,
      price: Number(productForm.price),
      unit: productForm.unit,
      stock: Number(productForm.stock),
      image_url: productForm.image_url.trim() || null,
      is_organic: productForm.is_organic,
      is_active: products.find((product) => product.id === editingProduct)?.is_active ?? true,
    }
    const response = editingProduct
      ? await supabase.from('products').update(payload).eq('id', editingProduct)
      : await supabase.from('products').insert(payload)
    if (response.error) {
      setError(`Product could not be saved: ${response.error.message}`)
      return
    }
    setProductForm({ ...emptyProduct, store_id: productForm.store_id })
    setEditingProduct(null)
    setNotice(editingProduct ? 'Product changes saved.' : 'Product created.')
    await refresh()
  }

  const editProduct = (product: ProductRecord) => {
    setEditingProduct(product.id)
    setProductForm({
      store_id: product.store_id,
      name: product.name,
      aliases: product.aliases.join(', '),
      category: product.category,
      price: String(product.price),
      unit: product.unit,
      stock: String(product.stock),
      image_url: product.image_url || '',
      is_organic: product.is_organic,
    })
  }

  const toggleProduct = async (product: ProductRecord) => {
    if (!supabase) return
    const { error: updateError } = await supabase.from('products').update({ is_active: !product.is_active }).eq('id', product.id)
    if (updateError) setError(`Product availability could not be changed: ${updateError.message}`)
    else await refresh()
  }

  const saveCategory = async (event: FormEvent) => {
    event.preventDefault()
    if (!supabase) return
    setError('')
    setNotice('')
    const payload = { name: categoryForm.name.trim(), sort_order: Number(categoryForm.sort_order) }
    const response = editingCategory
      ? await supabase.from('categories').update(payload).eq('name', editingCategory)
      : await supabase.from('categories').insert({ ...payload, is_active: true })
    if (response.error) {
      setError(`Category could not be saved: ${response.error.message}`)
      return
    }
    setCategoryForm(emptyCategory)
    setEditingCategory(null)
    setNotice(editingCategory ? 'Category changes saved.' : 'Category created.')
    await refresh()
  }

  const editCategory = (category: CategoryRecord) => {
    setEditingCategory(category.name)
    setCategoryForm({ name: category.name, sort_order: String(category.sort_order) })
  }

  const toggleCategory = async (category: CategoryRecord) => {
    if (!supabase) return
    const { error: updateError } = await supabase.from('categories').update({ is_active: !category.is_active }).eq('name', category.name)
    if (updateError) setError(`Category visibility could not be changed: ${updateError.message}`)
    else await refresh()
  }

  const savePromotion = async (event: FormEvent) => {
    event.preventDefault()
    if (!supabase) return
    setError('')
    setNotice('')
    const payload = {
      title: promotionForm.title.trim(),
      description: promotionForm.description.trim(),
      image_url: promotionForm.image_url.trim() || null,
      starts_at: promotionForm.starts_at ? new Date(promotionForm.starts_at).toISOString() : null,
      ends_at: promotionForm.ends_at ? new Date(promotionForm.ends_at).toISOString() : null,
      is_active: promotionForm.is_active,
    }
    const response = editingPromotion
      ? await supabase.from('promotions').update(payload).eq('id', editingPromotion)
      : await supabase.from('promotions').insert(payload)
    if (response.error) {
      setError(`Promotion could not be saved: ${response.error.message}`)
      return
    }
    setPromotionForm(emptyPromotion)
    setEditingPromotion(null)
    setNotice(editingPromotion ? 'Promotion changes saved.' : 'Promotion created.')
    await refresh()
  }

  const editPromotion = (promotion: PromotionRecord) => {
    const localDateTime = (value: string | null) => value ? new Date(value).toISOString().slice(0, 16) : ''
    setEditingPromotion(promotion.id)
    setPromotionForm({
      title: promotion.title,
      description: promotion.description,
      image_url: promotion.image_url || '',
      starts_at: localDateTime(promotion.starts_at),
      ends_at: localDateTime(promotion.ends_at),
      is_active: promotion.is_active,
    })
  }

  const togglePromotion = async (promotion: PromotionRecord) => {
    if (!supabase) return
    const { error: updateError } = await supabase.from('promotions').update({ is_active: !promotion.is_active }).eq('id', promotion.id)
    if (updateError) setError(`Promotion status could not be changed: ${updateError.message}`)
    else await refresh()
  }

  const updateOrderStatus = async (order: OrderRecord, status: OrderStatus) => {
    if (!supabase) return
    const { error: updateError } = await supabase.from('orders').update({ status }).eq('id', order.id)
    if (updateError) {
      setError(`Order ${order.order_number} could not be updated: ${updateError.message}`)
      return
    }
    setNotice(`Order ${order.order_number} updated.`)
    await refresh()
  }

  const uploadImage = async (file?: File) => {
    if (!supabase || !file) return
    if (!['image/jpeg', 'image/png', 'image/webp'].includes(file.type) || file.size > 5 * 1024 * 1024) {
      setError('Choose a JPG, PNG or WebP image under 5 MB.')
      return
    }
    setUploading(true)
    setError('')
    const path = `${props.userId}/${crypto.randomUUID()}-${file.name.replace(/[^a-zA-Z0-9._-]/g, '-')}`
    const { data, error: uploadError } = await supabase.storage.from('product-images').upload(path, file, {
      contentType: file.type,
      upsert: false,
    })
    setUploading(false)
    if (uploadError) {
      setError(`Image could not be uploaded: ${uploadError.message}`)
      return
    }
    const { data: publicUrl } = supabase.storage.from('product-images').getPublicUrl(data.path)
    setProductForm((current) => ({ ...current, image_url: publicUrl.publicUrl }))
  }

  return (
    <div className="admin-data">
      <div className="admin-data-header">
        <div><h2>{props.tab === 'Vendors' || props.tab === 'Stores' ? 'Vendor management' : props.tab === 'Products' ? 'Produce catalogue' : props.tab}</h2><p className="connection-state">Connected to Supabase</p></div>
        <button className="secondary-button" onClick={props.onSignOut}><LogOut size={16} /> Sign out</button>
      </div>
      {error && <p className="form-error" role="alert">{error}</p>}
      {notice && <p className="admin-notice" role="status"><Check size={16} /> {notice}</p>}
      {props.tab === 'Vendors' || props.tab === 'Stores' ? (
        <div className="admin-manage-grid">
          <section className="dashboard-card admin-editor">
            <h3>{editingStore ? 'Edit store' : 'Create a store'}</h3>
            <form onSubmit={saveStore}>
              <label>Business name<input required minLength={2} maxLength={120} value={storeForm.name} onChange={(event) => setStoreForm({ ...storeForm, name: event.target.value })} /></label>
              <label>URL slug<input required pattern="[a-z0-9]+(-[a-z0-9]+)*" value={storeForm.slug} onChange={(event) => setStoreForm({ ...storeForm, slug: event.target.value.toLowerCase() })} placeholder="green-valley-farm" /></label>
              <label>Business type<select value={storeForm.business_type} onChange={(event) => setStoreForm({ ...storeForm, business_type: event.target.value as StoreForm['business_type'] })}><option value="farm">Farm</option><option value="retail">Retail store</option><option value="wholesaler">Wholesaler</option></select></label>
              <label>Location<input required value={storeForm.location} onChange={(event) => setStoreForm({ ...storeForm, location: event.target.value })} placeholder="Madina Market, Accra" /></label>
              <label>Region<input required value={storeForm.region} onChange={(event) => setStoreForm({ ...storeForm, region: event.target.value })} /></label>
              <label>Delivery areas<input value={storeForm.delivery_areas} onChange={(event) => setStoreForm({ ...storeForm, delivery_areas: event.target.value })} placeholder="Madina, Adenta, East Legon" /></label>
              <label>Description<textarea value={storeForm.description} onChange={(event) => setStoreForm({ ...storeForm, description: event.target.value })} rows={3} /></label>
              <label className="admin-checkbox"><input type="checkbox" checked={storeForm.is_verified} onChange={(event) => setStoreForm({ ...storeForm, is_verified: event.target.checked })} /> Mark verified</label>
              <div className="form-button-row"><button className="primary-button"><Plus size={16} /> {editingStore ? 'Save changes' : 'Create store'}</button>{editingStore && <button type="button" className="secondary-button" onClick={() => { setEditingStore(null); setStoreForm(emptyStore) }}>Cancel</button>}</div>
            </form>
          </section>
          <section className="dashboard-card">
            <div className="card-heading"><h3>Stores ({stores.length})</h3><button onClick={() => void refresh()}>Refresh</button></div>
            {loading ? <p>Loading stores…</p> : stores.length === 0 ? <p>No stores yet. Create the first one.</p> : stores.map((store) => (
              <article className="admin-record" key={store.id}>
                <div className="admin-record-icon"><Store size={19} /></div>
                <div><strong>{store.name}</strong><small>{store.business_type} · {store.location} · {store.region}</small><small>{store.delivery_areas.join(', ') || 'No delivery areas set'}</small></div>
                <span className={`status-chip ${store.is_active ? 'active' : ''}`}>{store.is_active ? 'Active' : 'Paused'}</span>
                <button onClick={() => editStore(store)}>Edit</button><button onClick={() => void toggleStore(store)}>{store.is_active ? 'Pause' : 'Activate'}</button>
              </article>
            ))}
          </section>
        </div>
      ) : props.tab === 'Products' ? (
        <div className="admin-manage-grid">
          <section className="dashboard-card admin-editor">
            <h3>{editingProduct ? 'Edit produce' : 'Add produce / product'}</h3>
            {stores.length === 0 && <p>Create a store before adding products.</p>}
            <form onSubmit={saveProduct}>
              <label>Store<select required value={productForm.store_id} onChange={(event) => setProductForm({ ...productForm, store_id: event.target.value })}><option value="">Select store</option>{stores.filter((store) => store.is_active).map((store) => <option key={store.id} value={store.id}>{store.name}</option>)}</select></label>
              <label>Produce name<input required minLength={2} maxLength={120} value={productForm.name} onChange={(event) => setProductForm({ ...productForm, name: event.target.value })} placeholder="Kontomire" /></label>
              <label>Local / alternate names<input value={productForm.aliases} onChange={(event) => setProductForm({ ...productForm, aliases: event.target.value })} placeholder="cocoyam leaves, taro leaves" /></label>
              <label>Category<select required value={productForm.category} onChange={(event) => setProductForm({ ...productForm, category: event.target.value })}>{categories.map((category) => <option key={category.name}>{category.name}</option>)}</select></label>
              <div className="admin-form-row"><label>Price (GH₵)<input required type="number" min="0" step="0.01" value={productForm.price} onChange={(event) => setProductForm({ ...productForm, price: event.target.value })} /></label><label>Unit<input required value={productForm.unit} onChange={(event) => setProductForm({ ...productForm, unit: event.target.value })} placeholder="bunch, crate" /></label></div>
              <label>Stock<input required type="number" min="0" step="1" value={productForm.stock} onChange={(event) => setProductForm({ ...productForm, stock: event.target.value })} /></label>
              <label>Image URL<input type="url" value={productForm.image_url} onChange={(event) => setProductForm({ ...productForm, image_url: event.target.value })} placeholder="https://…" /></label>
              <label className="upload-field"><Upload size={16} /> {uploading ? 'Uploading image…' : 'Upload image (JPG, PNG, WebP; max 5 MB)'}<input type="file" accept="image/jpeg,image/png,image/webp" disabled={uploading} onChange={(event) => void uploadImage(event.target.files?.[0])} /></label>
              <label className="admin-checkbox"><input type="checkbox" checked={productForm.is_organic} onChange={(event) => setProductForm({ ...productForm, is_organic: event.target.checked })} /> Organic</label>
              <div className="form-button-row"><button className="primary-button" disabled={stores.length === 0}><Plus size={16} /> {editingProduct ? 'Save changes' : 'Add product'}</button>{editingProduct && <button type="button" className="secondary-button" onClick={() => { setEditingProduct(null); setProductForm(emptyProduct) }}>Cancel</button>}</div>
            </form>
          </section>
          <section className="dashboard-card">
            <div className="card-heading"><h3>Products ({products.length})</h3><button onClick={() => void refresh()}>Refresh</button></div>
            {loading ? <p>Loading products…</p> : products.length === 0 ? <p>No products yet. Add produce after creating a store.</p> : products.map((product) => (
              <article className="admin-record" key={product.id}>
                {product.image_url ? <img className="admin-record-image" src={product.image_url} alt="" /> : <div className="admin-record-icon"><Store size={19} /></div>}
                <div><strong>{product.name}</strong><small>{stores.find((store) => store.id === product.store_id)?.name || 'Unknown store'} · GH₵{Number(product.price).toFixed(2)} / {product.unit}</small><small>{product.stock} in stock · {product.category}</small></div>
                <span className={`status-chip ${product.is_active ? 'active' : ''}`}>{product.is_active ? 'Live' : 'Hidden'}</span>
                <button onClick={() => editProduct(product)}>Edit</button><button onClick={() => void toggleProduct(product)}>{product.is_active ? 'Hide' : 'Publish'}</button>
              </article>
            ))}
          </section>
        </div>
      ) : props.tab === 'Categories' ? (
        <div className="admin-manage-grid">
          <section className="dashboard-card admin-editor">
            <h3>{editingCategory ? 'Edit category' : 'Add category'}</h3>
            <form onSubmit={saveCategory}>
              <label>Category name<input required minLength={2} maxLength={80} value={categoryForm.name} onChange={(event) => setCategoryForm({ ...categoryForm, name: event.target.value })} placeholder="Seasonal produce" /></label>
              <label>Display order<input required type="number" min="0" step="1" value={categoryForm.sort_order} onChange={(event) => setCategoryForm({ ...categoryForm, sort_order: event.target.value })} /></label>
              <div className="form-button-row"><button className="primary-button"><Plus size={16} /> {editingCategory ? 'Save changes' : 'Add category'}</button>{editingCategory && <button type="button" className="secondary-button" onClick={() => { setEditingCategory(null); setCategoryForm(emptyCategory) }}>Cancel</button>}</div>
            </form>
          </section>
          <section className="dashboard-card">
            <div className="card-heading"><h3>Categories ({categories.length})</h3><button onClick={() => void refresh()}>Refresh</button></div>
            {loading ? <p>Loading categories…</p> : categories.length === 0 ? <p>No categories yet. Add one to organize products.</p> : categories.map((category) => (
              <article className="admin-record" key={category.name}>
                <div className="admin-record-icon"><Tags size={19} /></div>
                <div><strong>{category.name}</strong><small>Display order {category.sort_order}</small></div>
                <span className={`status-chip ${category.is_active ? 'active' : ''}`}>{category.is_active ? 'Visible' : 'Hidden'}</span>
                <button onClick={() => editCategory(category)}>Edit</button><button onClick={() => void toggleCategory(category)}>{category.is_active ? 'Hide' : 'Show'}</button>
              </article>
            ))}
          </section>
        </div>
      ) : props.tab === 'Promotions' ? (
        <div className="admin-manage-grid">
          <section className="dashboard-card admin-editor">
            <h3>{editingPromotion ? 'Edit promotion' : 'Create a promotion'}</h3>
            <form onSubmit={savePromotion}>
              <label>Title<input required minLength={2} maxLength={120} value={promotionForm.title} onChange={(event) => setPromotionForm({ ...promotionForm, title: event.target.value })} placeholder="Fresh harvest this week" /></label>
              <label>Description<textarea value={promotionForm.description} onChange={(event) => setPromotionForm({ ...promotionForm, description: event.target.value })} rows={3} maxLength={500} /></label>
              <label>Image URL<input type="url" value={promotionForm.image_url} onChange={(event) => setPromotionForm({ ...promotionForm, image_url: event.target.value })} placeholder="https://…" /></label>
              <div className="admin-form-row"><label>Starts at<input type="datetime-local" value={promotionForm.starts_at} onChange={(event) => setPromotionForm({ ...promotionForm, starts_at: event.target.value })} /></label><label>Ends at<input type="datetime-local" value={promotionForm.ends_at} onChange={(event) => setPromotionForm({ ...promotionForm, ends_at: event.target.value })} /></label></div>
              <label className="admin-checkbox"><input type="checkbox" checked={promotionForm.is_active} onChange={(event) => setPromotionForm({ ...promotionForm, is_active: event.target.checked })} /> Active</label>
              <div className="form-button-row"><button className="primary-button"><Plus size={16} /> {editingPromotion ? 'Save changes' : 'Create promotion'}</button>{editingPromotion && <button type="button" className="secondary-button" onClick={() => { setEditingPromotion(null); setPromotionForm(emptyPromotion) }}>Cancel</button>}</div>
            </form>
          </section>
          <section className="dashboard-card">
            <div className="card-heading"><h3>Promotions ({promotions.length})</h3><button onClick={() => void refresh()}>Refresh</button></div>
            {loading ? <p>Loading promotions…</p> : promotions.length === 0 ? <p>No promotions yet. Active promotions appear on the storefront.</p> : promotions.map((promotion) => (
              <article className="admin-record" key={promotion.id}>
                <div className="admin-record-icon"><TicketPercent size={19} /></div>
                <div><strong>{promotion.title}</strong><small>{promotion.description || 'No description'}</small><small>{promotion.starts_at ? new Date(promotion.starts_at).toLocaleString() : 'No start date'} · {promotion.ends_at ? new Date(promotion.ends_at).toLocaleString() : 'No end date'}</small></div>
                <span className={`status-chip ${promotion.is_active ? 'active' : ''}`}>{promotion.is_active ? 'Active' : 'Paused'}</span>
                <button onClick={() => editPromotion(promotion)}>Edit</button><button onClick={() => void togglePromotion(promotion)}>{promotion.is_active ? 'Pause' : 'Activate'}</button>
              </article>
            ))}
          </section>
        </div>
      ) : props.tab === 'Orders' ? (
        <section className="dashboard-card">
          <div className="card-heading"><h3>Orders ({orders.length})</h3><button onClick={() => void refresh()}>Refresh</button></div>
          <p className="admin-help">Checkout is still a preview and does not create live orders. Orders will appear here once a trusted order flow is connected.</p>
          {loading ? <p>Loading orders…</p> : orders.length === 0 ? <p>No orders recorded.</p> : orders.map((order) => (
            <article className="admin-order-row" key={order.id}>
              <div><strong>{order.order_number}</strong><small>{order.customer_name} · {order.customer_email || order.customer_phone || 'No contact provided'}</small><small>{order.delivery_address}, {order.region}</small><small>{orderItems.filter((item) => item.order_id === order.id).map((item) => `${item.quantity} × ${item.product_name}`).join(' · ') || 'No line items'}</small></div>
              <strong>GH₵{Number(order.total).toFixed(2)}</strong>
              <span className="status-chip">{order.payment_status}</span>
              <label>Status<select value={order.status} onChange={(event) => void updateOrderStatus(order, event.target.value as OrderStatus)}>{orderStatuses.map((status) => <option key={status} value={status}>{status.replace(/_/g, ' ')}</option>)}</select></label>
            </article>
          ))}
        </section>
      ) : props.tab === 'Customers' ? (
        <section className="dashboard-card">
          <div className="card-heading"><h3>Customers ({customers.length})</h3><button onClick={() => void refresh()}>Refresh</button></div>
          <p className="admin-help">Customer records come from Supabase Auth profiles. The storefront’s shopper sign-in is currently a demo and does not create accounts.</p>
          {loading ? <p>Loading customers…</p> : customers.length === 0 ? <p>No registered customer accounts yet.</p> : customers.map((customer) => (
            <article className="admin-customer-row" key={customer.id}>
              <div className="admin-record-icon"><Users size={19} /></div>
              <div><strong>{customer.display_name || 'Customer'}</strong><small>{customer.email || customer.id}</small></div>
              <small>Joined {new Date(customer.created_at).toLocaleDateString()}</small>
            </article>
          ))}
        </section>
      ) : props.tab === 'Overview' ? (
        <section className="dashboard-card">
          <h3>Store overview</h3>
          <p>Manage the catalogue and storefront content here. Changes are saved to Supabase and protected by database access policies.</p>
          <div className="metric-grid">
            <article><span>Vendors</span><strong>{stores.length}</strong><small>Connected records</small></article>
            <article><span>Products</span><strong>{products.length}</strong><small>Connected records</small></article>
            <article><span>Active promotions</span><strong>{promotions.filter((promotion) => promotion.is_active).length}</strong><small>Scheduled or live</small></article>
            <article><span>Orders</span><strong>{orders.length}</strong><small>Checkout integration pending</small></article>
          </div>
          <div className="admin-help"><strong>To finish setup:</strong> apply the Supabase schema, configure the public project URL and anon key in Netlify, then promote your own account to admin in Supabase SQL Editor.</div>
        </section>
      ) : (
        <section className="dashboard-card">
          <h3>Admin overview</h3>
          <p>Manage stores and product catalogue from this workspace. Changes save directly to the connected database.</p>
          <div className="metric-grid"><article><span>Stores</span><strong>{stores.length}</strong><small>Connected records</small></article><article><span>Products</span><strong>{products.length}</strong><small>Connected records</small></article></div>
          {error && <button className="secondary-button" onClick={() => void refresh()}>Retry data load</button>}
        </section>
      )}
    </div>
  )
}
