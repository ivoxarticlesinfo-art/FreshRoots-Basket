import { useEffect, useState, type FormEvent } from 'react'
import { Check, LogOut, Plus, Store, Upload } from 'lucide-react'
import type { Session } from '@supabase/supabase-js'
import { supabase, supabaseConfigured, type ProductRecord, type StoreRecord } from './supabase'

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

export function AdminConsole({ tab }: AdminConsoleProps) {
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

  return <AdminDataWorkspace tab={tab} userId={session.user.id} onSignOut={() => void signOut()} />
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
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState('')
  const [notice, setNotice] = useState('')
  const [editingStore, setEditingStore] = useState<string | null>(null)
  const [editingProduct, setEditingProduct] = useState<string | null>(null)
  const [storeForm, setStoreForm] = useState<StoreForm>(emptyStore)
  const [productForm, setProductForm] = useState<ProductForm>(emptyProduct)
  const [uploading, setUploading] = useState(false)

  const refresh = async () => {
    if (!supabase) return
    const [storeResponse, productResponse] = await Promise.all([
      supabase.from('stores').select('*').order('created_at', { ascending: false }),
      supabase.from('products').select('*').order('created_at', { ascending: false }),
    ])
    if (storeResponse.error || productResponse.error) {
      setError(`Could not load catalogue: ${storeResponse.error?.message || productResponse.error?.message}`)
    } else {
      setStores(storeResponse.data || [])
      setProducts(productResponse.data || [])
    }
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
      is_active: true,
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
      is_active: true,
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
        <div><h2>{props.tab === 'Stores' ? 'Store management' : props.tab === 'Products' ? 'Produce catalogue' : 'Admin control panel'}</h2><p className="connection-state">Connected to Supabase</p></div>
        <button className="secondary-button" onClick={props.onSignOut}><LogOut size={16} /> Sign out</button>
      </div>
      {error && <p className="form-error" role="alert">{error}</p>}
      {notice && <p className="admin-notice" role="status"><Check size={16} /> {notice}</p>}
      {props.tab === 'Stores' ? (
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
              <label>Category<select value={productForm.category} onChange={(event) => setProductForm({ ...productForm, category: event.target.value })}>{['Leafy Greens', 'Fruiting Vegetables', 'Roots & Tubers', 'Alliums & Herbs', 'Legumes & Beans', 'Mushrooms', 'Exotic'].map((category) => <option key={category}>{category}</option>)}</select></label>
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
