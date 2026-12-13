import { useEffect, useMemo, useRef, useState, type CSSProperties, type Dispatch, type SetStateAction, type FormEvent, type SyntheticEvent } from 'react'
import {
  ArrowLeft, Bell, ChevronRight, CircleUserRound, Heart, House, MapPin,
  Minus, PackageCheck, Plus, Search, ShoppingBasket, ShoppingCart,
  Store, Truck, UserRound, X, Check, Clock3, Star, ShieldCheck, Leaf,
  LayoutDashboard, Package, Users, Bike, Phone,
  MessageCircle, CreditCard, Navigation, WalletCards, LogOut, SlidersHorizontal,
  Upload, ReceiptText, LocateFixed, AlertCircle, Globe, Bean, Carrot, Cherry,
  Citrus, CircleDot, Flower2, Sprout, type LucideIcon,
} from 'lucide-react'
import { categories, products, stores, type CategoryName, type Product, type Store as StoreType } from './freshrootsData'
import { calculateDeliveryFee, deliveryZones } from './delivery'
import { translations, type Language } from './i18n'
import { AdminConsole } from './AdminConsole'
import { supabase, supabaseConfigured, type ProductRecord, type PromotionRecord, type StoreRecord } from './supabase'
import './App.css'

type View = 'home' | 'shop' | 'stores' | 'cart' | 'checkout' | 'tracking' | 'vendor' | 'rider' | 'admin' | 'account'
type Role = 'Shopper' | 'Vendor' | 'Rider' | 'Admin'
interface CartItem { product: Product; quantity: number }
interface Toast { id: number; text: string }

const gh = (value: number) => `GH₵${value.toFixed(2)}`
const DEFAULT_DELIVERY_AREA = 'East Legon'
const DEFAULT_DELIVERY_DISTANCE_KM = 6.4
const SERVICE_FEE = 2.5
const trackingLandmarkUpdates = [
  'Rider is at East Legon near American House',
  'Rider is on Spintex Road near Tetteh Quarshie',
  'Rider is at Spintex Road near Coca-Cola roundabout',
]

const categoryIcons: Record<CategoryName, LucideIcon> = {
  'Leafy Greens': Leaf,
  'Fruiting Vegetables': Cherry,
  'Roots & Tubers': Carrot,
  'Alliums & Herbs': Sprout,
  'Legumes & Beans': Bean,
  Mushrooms: CircleDot,
  Exotic: Citrus,
  Organic: Flower2,
}

const categoryImages: Record<CategoryName, string> = {
  'Leafy Greens': '/images/leafy.webp',
  'Fruiting Vegetables': '/images/fruiting.webp',
  'Roots & Tubers': '/images/roots.webp',
  'Alliums & Herbs': '/images/alliums.webp',
  'Legumes & Beans': '/images/legumes.webp',
  Mushrooms: '/images/mushrooms.webp',
  Exotic: '/images/exotic.webp',
  Organic: '/images/organic.webp',
}

function CategoryIcon({ name, size = 20 }: { name: string; size?: number }) {
  const Icon = categoryIcons[name as CategoryName] || CircleDot
  return <Icon size={size} strokeWidth={1.8} aria-hidden="true" />
}

function useDialogFocus<T extends HTMLElement>(onClose: () => void, trapFocus = true) {
  const dialogRef = useRef<T | null>(null)
  const closeRef = useRef(onClose)

  useEffect(() => {
    closeRef.current = onClose
  }, [onClose])

  useEffect(() => {
    const dialog = dialogRef.current
    if (!dialog) return

    const previousFocus = document.activeElement instanceof HTMLElement ? document.activeElement : null
    const selector = 'a[href], button:not([disabled]), input:not([disabled]), select:not([disabled]), textarea:not([disabled]), [tabindex]:not([tabindex="-1"])'
    const focusable = () => Array.from(dialog.querySelectorAll<HTMLElement>(selector))
    const candidates = focusable()
    ;(candidates[0] || dialog).focus({ preventScroll: true })

    const handleKeyDown = (event: globalThis.KeyboardEvent) => {
      if (event.key === 'Escape') {
        event.preventDefault()
        closeRef.current()
        return
      }
      if (!trapFocus || event.key !== 'Tab') return

      const currentFocusable = focusable()
      if (!currentFocusable.length) {
        event.preventDefault()
        dialog.focus()
        return
      }
      const first = currentFocusable[0]
      const last = currentFocusable[currentFocusable.length - 1]
      if (!dialog.contains(document.activeElement)) {
        event.preventDefault()
        first.focus()
      } else if (event.shiftKey && document.activeElement === first) {
        event.preventDefault()
        last.focus()
      } else if (!event.shiftKey && document.activeElement === last) {
        event.preventDefault()
        first.focus()
      }
    }

    document.addEventListener('keydown', handleKeyDown)
    return () => {
      document.removeEventListener('keydown', handleKeyDown)
      if (previousFocus?.isConnected) previousFocus.focus({ preventScroll: true })
    }
  }, [trapFocus])

  return dialogRef
}

function handleProductImageError(event: SyntheticEvent<HTMLImageElement>) {
  const image = event.currentTarget
  if (image.src.endsWith('/freshroots-basket-icon.svg')) return
  image.src = '/freshroots-basket-icon.svg'
  image.classList.add('image-fallback')
}

function readCart(): CartItem[] {
  try {
    const saved = localStorage.getItem('freshroots.cart')
    return saved ? JSON.parse(saved) : []
  } catch {
    return []
  }
}

function toStore(record: StoreRecord): StoreType {
  return {
    id: record.id,
    name: record.name,
    location: record.location || record.region,
    rating: 4.8,
    deliveryArea: record.delivery_areas,
    verified: record.is_verified,
    type: record.business_type === 'farm' ? 'Farm' : record.business_type === 'wholesaler' ? 'Wholesaler' : 'Retail',
    accent: record.business_type === 'farm' ? '#1F7A3A' : record.business_type === 'wholesaler' ? '#14532D' : '#D63A2F',
  }
}

function toProduct(record: ProductRecord): Product {
  return {
    id: record.id,
    name: record.name,
    aliases: record.aliases,
    category: record.category,
    price: Number(record.price),
    unit: record.unit,
    stock: record.stock,
    storeId: record.store_id,
    image: record.image_url || '/freshroots-basket-icon.svg',
    rating: 4.8,
    organic: record.is_organic,
    fresh: true,
    badge: record.is_organic ? 'Organic' : undefined,
  }
}

export default function App() {
  const [view, setView] = useState<View>('home')
  const [role, setRole] = useState<Role>('Shopper')
  const [cart, setCart] = useState<CartItem[]>(readCart)
  const [catalogProducts, setCatalogProducts] = useState(products)
  const [catalogStores, setCatalogStores] = useState(stores)
  const [catalogCategories, setCatalogCategories] = useState(categories)
  const [catalogPromotions, setCatalogPromotions] = useState<PromotionRecord[]>([])
  const [search, setSearch] = useState('')
  const [category, setCategory] = useState('All')
  const [browseMode, setBrowseMode] = useState<'Vegetables' | 'Stores' | 'Wholesale'>('Vegetables')
  const [selectedProduct, setSelectedProduct] = useState<Product | null>(null)
  const [selectedStore, setSelectedStore] = useState<StoreType | null>(null)
  const [authOpen, setAuthOpen] = useState(false)
  const [signedIn, setSignedIn] = useState(false)
  const [region, setRegion] = useState('Accra')
  const [language, setLanguage] = useState<'EN' | 'TW'>('EN')
  const [menuOpen, setMenuOpen] = useState(false)
  const [toast, setToast] = useState<Toast | null>(null)
  const [favourites, setFavourites] = useState<Array<number | string>>(() => {
    try { return JSON.parse(localStorage.getItem('freshroots.favourites') || '[]') } catch { return [] }
  })
  const [catalogError, setCatalogError] = useState('')

  useEffect(() => localStorage.setItem('freshroots.cart', JSON.stringify(cart)), [cart])
  useEffect(() => localStorage.setItem('freshroots.favourites', JSON.stringify(favourites)), [favourites])

  const notify = (text: string) => {
    const item = { id: Date.now(), text }
    setToast(item)
    window.setTimeout(() => setToast((current) => current?.id === item.id ? null : current), 2600)
  }

  useEffect(() => {
    const client = supabase
    if (!supabaseConfigured || !client) return

    let active = true
    const loadCatalog = async () => {
      const [storeResponse, productResponse, categoryResponse, promotionResponse] = await Promise.all([
        client.from('stores').select('*').order('created_at', { ascending: false }),
        client.from('products').select('*').order('created_at', { ascending: false }),
        client.from('categories').select('name, sort_order').order('sort_order', { ascending: true }),
        client.from('promotions').select('*').eq('is_active', true).order('created_at', { ascending: false }),
      ])
      if (!active) return
      if (storeResponse.error || productResponse.error || categoryResponse.error || promotionResponse.error) {
        const message = storeResponse.error?.message
          || productResponse.error?.message
          || categoryResponse.error?.message
          || promotionResponse.error?.message
          || 'Unknown database error'
        setCatalogError(`Marketplace catalogue could not be refreshed: ${message}`)
        console.error('FreshRoots catalogue refresh failed.', message)
        return
      }

      setCatalogError('')
      const databaseStores = (storeResponse.data || []).map(toStore)
      const databaseProducts = (productResponse.data || []).map(toProduct)
      const productCounts = new Map<string, number>()
      for (const product of databaseProducts) {
        productCounts.set(product.category, (productCounts.get(product.category) || 0) + 1)
      }
      setCatalogStores(databaseStores)
      setCatalogProducts(databaseProducts)
      setCatalogCategories((categoryResponse.data || []).map((item) => ({
        name: item.name,
        count: productCounts.get(item.name) || 0,
      })))
      setCatalogPromotions(promotionResponse.data || [])
    }

    void loadCatalog()
    return () => { active = false }
  }, [])

  const cartCount = cart.reduce((sum, item) => sum + item.quantity, 0)
  const subtotal = cart.reduce((sum, item) => sum + item.product.price * item.quantity, 0)

  const addToCart = (product: Product) => {
    setCart((current) => {
      const found = current.find((item) => item.product.id === product.id)
      return found
        ? current.map((item) => item.product.id === product.id ? { ...item, quantity: item.quantity + 1 } : item)
        : [...current, { product, quantity: 1 }]
    })
    notify(`${product.name} added to basket`)
  }

  const updateQuantity = (productId: number | string, delta: number) => {
    setCart((current) => current
      .map((item) => item.product.id === productId ? { ...item, quantity: item.quantity + delta } : item)
      .filter((item) => item.quantity > 0))
  }

  const navigate = (next: View) => {
    setView(next)
    setMenuOpen(false)
    window.scrollTo({ top: 0, behavior: 'smooth' })
  }

  const visibleProducts = useMemo(() => {
    const query = search.trim().toLowerCase()
    return catalogProducts.filter((product) => {
      const categoryMatch = category === 'All' || product.category === category
      const queryMatch = !query || [product.name, ...product.aliases, product.category]
        .some((value) => value.toLowerCase().includes(query))
      return categoryMatch && queryMatch
    })
  }, [search, category, catalogProducts])

  if (window.location.pathname.replace(/\/+$/, '') === '/admin') {
    return <div className="freshroots-app admin-route"><AdminConsole tab="Overview" /></div>
  }

  const roleDashboard = role !== 'Shopper'

  return (
    <div className="freshroots-app">
      <header className="topbar">
        <button className="brand-button" onClick={() => navigate('home')} aria-label="FreshRoots home">
          <img src="/freshroots-basket-icon.svg" alt="" />
          <span className="brand-name"><span className="brand-fresh">Fresh</span><span className="brand-roots">Roots</span></span>
        </button>
        <button className="delivery-location" onClick={() => {
          const regions = ['Accra', 'Kumasi', 'Takoradi', 'Tamale']
          const next = regions[(regions.indexOf(region) + 1) % regions.length]
          setRegion(next)
          notify(`Region changed to ${next}`)
        }}>
          <MapPin size={17} />
          <span><small>Deliver in</small><strong>{region}</strong></span>
        </button>
        <div className="desktop-search">
          <Search size={18} />
          <input
            value={search}
            onChange={(event) => setSearch(event.target.value)}
            onFocus={() => navigate('shop')}
            placeholder="Search tomatoes, kontomire..."
            aria-label="Search vegetables"
          />
        </div>
        <nav className="top-actions" aria-label="Account actions">
          <button
            className="language-button"
            onClick={() => setLanguage((current) => current === 'EN' ? 'TW' : 'EN')}
            aria-label="Switch language"
          ><Globe size={17} /> {language}</button>
          <button className="icon-button notification-button" onClick={() => notify('Demo preview: notifications are not connected.')} aria-label="Notifications">
            <Bell size={21} />
            <span />
          </button>
          {signedIn ? (
            <button className="profile-button" onClick={() => setMenuOpen((open) => !open)}>
              <span>AK</span>
              <small>Akosua</small>
            </button>
          ) : (
            <button className="sign-in-button" onClick={() => setAuthOpen(true)}>Sign in</button>
          )}
          <button className="cart-button" onClick={() => navigate('cart')} aria-label={`Basket with ${cartCount} ${cartCount === 1 ? 'item' : 'items'}`}>
            <ShoppingCart size={20} />
            {cartCount > 0 && <b>{cartCount}</b>}
          </button>
        </nav>
        {menuOpen && (
          <div className="account-menu">
            <button onClick={() => navigate('account')}><CircleUserRound size={18} /> My account</button>
            <button onClick={() => navigate('tracking')}><PackageCheck size={18} /> Track orders</button>
            <button onClick={() => { setSignedIn(false); setMenuOpen(false); notify('Demo account signed out.') }}>
              <LogOut size={18} /> Sign out
            </button>
          </div>
        )}
      </header>

      {!import.meta.env.PROD && (
        <aside className="preview-banner" role="note">
          <strong>Marketplace preview</strong>
          <span>Sample listings; shopper sign-in, checkout and delivery are not connected in this build.</span>
        </aside>
      )}

      {catalogError && <p className="form-error catalog-error" role="alert">{catalogError}</p>}

      {roleDashboard ? (
        <Dashboard
          role={role}
          setRole={setRole}
          view={view}
          navigate={navigate}
          notify={notify}
        />
      ) : (
        <>
          {view === 'home' && (
            <HomePage
              onSearch={() => navigate('shop')}
              search={search}
              setSearch={setSearch}
              products={catalogProducts}
              stores={catalogStores}
              categoryOptions={catalogCategories}
              promotions={catalogPromotions}
              category={category}
              setCategory={setCategory}
              navigate={navigate}
              onProduct={setSelectedProduct}
              onStore={setSelectedStore}
              addToCart={addToCart}
              favourites={favourites}
              setFavourites={setFavourites}
              language={language}
            />
          )}
          {view === 'shop' && (
            <ShopPage
              products={visibleProducts}
              stores={catalogStores}
              categoryOptions={catalogCategories}
              search={search}
              setSearch={setSearch}
              category={category}
              setCategory={setCategory}
              browseMode={browseMode}
              setBrowseMode={setBrowseMode}
              onProduct={setSelectedProduct}
              onStore={setSelectedStore}
              addToCart={addToCart}
              favourites={favourites}
              setFavourites={setFavourites}
            />
          )}
          {view === 'cart' && (
            <CartPage cart={cart} updateQuantity={updateQuantity} subtotal={subtotal} navigate={navigate} />
          )}
          {view === 'checkout' && (
            <CheckoutPage
              cart={cart}
              subtotal={subtotal}
              storeCount={new Set(cart.map((item) => item.product.storeId)).size}
              navigate={navigate}
            />
          )}
          {view === 'tracking' && <TrackingPage />}
          {view === 'account' && (
            <AccountPage
              signedIn={signedIn}
              onSignIn={() => setAuthOpen(true)}
              navigate={navigate}
              notify={notify}
            />
          )}
        </>
      )}

      {role === 'Shopper' && (
        <nav className="mobile-nav" aria-label="Primary">
          <button className={view === 'home' ? 'active' : ''} onClick={() => navigate('home')}><House /> <span>Home</span></button>
          <button className={view === 'shop' ? 'active' : ''} onClick={() => navigate('shop')}><Search /> <span>Browse</span></button>
          <button onClick={() => navigate('tracking')}><PackageCheck /> <span>Orders</span></button>
          <button className={view === 'account' ? 'active' : ''} onClick={() => navigate('account')}><UserRound /> <span>Account</span></button>
        </nav>
      )}

      {selectedProduct && (
        <ProductModal
          product={selectedProduct}
          store={catalogStores.find((store) => store.id === selectedProduct.storeId) || stores[0]}
          addToCart={addToCart}
          close={() => setSelectedProduct(null)}
          favourite={favourites.includes(selectedProduct.id)}
          toggleFavourite={() => setFavourites((current) =>
            current.includes(selectedProduct.id)
              ? current.filter((id) => id !== selectedProduct.id)
              : [...current, selectedProduct.id])}
          onStore={(store) => {
            setSelectedProduct(null)
            setSelectedStore(store)
          }}
        />
      )}
      {selectedStore && (
        <StoreModal
          store={selectedStore}
          products={catalogProducts}
          close={() => setSelectedStore(null)}
          onProduct={(product) => {
            setSelectedStore(null)
            setSelectedProduct(product)
          }}
          addToCart={addToCart}
        />
      )}
      {authOpen && (
        <AuthModal
          close={() => setAuthOpen(false)}
          onSignedIn={() => {
            setSignedIn(true)
            setAuthOpen(false)
            notify('Demo account preview opened; profile changes are not saved.')
          }}
        />
      )}
      {toast && <div className="toast" role="status"><Check size={17} /> {toast.text}</div>}
    </div>
  )
}

function HomePage(props: {
  onSearch: () => void
  search: string
  setSearch: (value: string) => void
  products: Product[]
  stores: StoreType[]
  categoryOptions: Array<{ name: string; count: number }>
  promotions: PromotionRecord[]
  category: string
  setCategory: (value: string) => void
  navigate: (view: View) => void
  onProduct: (product: Product) => void
  onStore: (store: StoreType) => void
  addToCart: (product: Product) => void
  favourites: Array<number | string>
  setFavourites: Dispatch<SetStateAction<Array<number | string>>>
  language: Language
}) {
  const dealProducts = props.products.slice(0, 8)
  const copy = translations[props.language]
  return (
    <main>
      <section className="hero">
        <div className="hero-copy">
          <h1>{copy.heroTitle}</h1>
          <p>{copy.heroSubtitle}</p>
          <div className="hero-search">
            <Search size={20} />
            <input
              value={props.search}
              onChange={(event) => props.setSearch(event.target.value)}
              placeholder={copy.searchPlaceholder}
              onKeyDown={(event) => event.key === 'Enter' && props.onSearch()}
            />
            <button onClick={props.onSearch}>{copy.search}</button>
          </div>
        </div>
        <div className="hero-art">
          <img className="hero-photo" src="/images/hero.webp" alt="Fresh Ghanaian vegetables in a market" width="1200" height="800" />
          <img className="hero-brand-mark" src="/freshroots-basket-icon.svg" alt="FreshRoots Basket" width="1024" height="1024" />
          <button className="float-chip chip-one" onClick={() => { props.setSearch('Kontomire'); props.onSearch() }}><Leaf size={16} /> Kontomire</button>
          <button className="float-chip chip-two" onClick={() => { props.setSearch('Tomatoes'); props.onSearch() }}><Cherry size={16} /> Tomatoes</button>
        </div>
      </section>

      <section className="section compact-section">
        <div className="section-heading">
          <div><h2>What are you cooking?</h2></div>
          <button className="text-button" onClick={() => props.navigate('shop')}>View all <ChevronRight size={16} /></button>
        </div>
        <div className="category-grid">
          {props.categoryOptions.map((item) => (
            <button
              className="category-card"
              key={item.name}
              onClick={() => { props.setCategory(item.name); props.navigate('shop') }}
            >
              <span className="category-icon"><img src={categoryImages[item.name as CategoryName] || categoryImages.Exotic} alt="" width="40" height="40" loading="lazy" /></span>
              <strong>{item.name}</strong>
              <small>{item.count} items</small>
            </button>
          ))}
        </div>
      </section>

      <section className="section recipe-section">
        <div className="section-heading">
          <div><h2>Tonight's idea: garden egg stew</h2></div>
        </div>
        <div className="recipe-card">
          <div className="recipe-visual"><img src="/images/recipe.webp" alt="Fresh ingredients for garden egg stew" width="700" height="500" loading="lazy" /></div>
          <div><strong>Garden Egg Stew Pack</strong><p>Garden eggs, tomatoes, pepper, onion and scent leaf. Everything for 4 servings.</p><b>GH₵42.00</b></div>
          <button className="primary-button" onClick={() => {
            props.products.filter((product) => ['Garden Eggs', 'Tomatoes', 'Green Pepper', 'Onions', 'Scent Leaf'].includes(product.name))
              .forEach(props.addToCart)
          }}>Add recipe basket</button>
        </div>
      </section>

      <section className="section">
        <div className="section-heading">
          <div><h2>Fresh today</h2></div>
          <button className="text-button" onClick={() => props.navigate('shop')}>See all <ChevronRight size={16} /></button>
        </div>
        <ProductRail
          products={dealProducts}
          onProduct={props.onProduct}
          addToCart={props.addToCart}
          favourites={props.favourites}
          setFavourites={props.setFavourites}
        />
      </section>

      <section className="promo-grid">
        {props.promotions.length ? props.promotions.slice(0, 2).map((promotion, index) => (
          <button className={`promo-card ${index % 2 === 0 ? 'green' : 'red'}`} key={promotion.id} onClick={() => props.navigate('shop')}>
            {promotion.image_url && <img className="promo-image" src={promotion.image_url} alt="" />}
            <span>FreshRoots promotion</span>
            <strong>{promotion.title}</strong>
            <b>{promotion.description || 'Shop fresh produce'} <ChevronRight size={15} /></b>
          </button>
        )) : (
          <>
            <button className="promo-card green" onClick={() => props.navigate('shop')}>
              <span>Weekly soup pack</span>
              <strong>Everything for a<br />perfect Ghanaian soup</strong>
              <b>From GH₵38 <ChevronRight size={15} /></b>
            </button>
            <button className="promo-card red" onClick={() => props.navigate('shop')}>
              <span>Market favourites</span>
              <strong>Build your own<br />fresh basket</strong>
              <b>Shop produce <ChevronRight size={15} /></b>
            </button>
          </>
        )}
      </section>

      <section className="section">
        <div className="section-heading">
          <div><h2>Trusted farms & stores</h2></div>
        </div>
        <div className="store-grid">
          {props.stores.slice(0, 4).map((store) => (
            <button className="store-card" key={store.id} onClick={() => props.onStore(store)}>
              <div className="store-cover" style={{ '--store-accent': store.accent } as CSSProperties}>
                <img src="/images/organic.webp" alt="" width="700" height="500" loading="lazy" />
              </div>
              <div className="store-info">
                <div><strong>{store.name}</strong>{store.verified && <ShieldCheck size={16} />}</div>
                <p>{store.location}</p>
                <small><Star size={13} fill="currentColor" /> {store.rating} · {store.type}</small>
              </div>
            </button>
          ))}
        </div>
      </section>
    </main>
  )
}

function ProductRail(props: {
  products: Product[]
  onProduct: (product: Product) => void
  addToCart: (product: Product) => void
  favourites: Array<number | string>
  setFavourites: Dispatch<SetStateAction<Array<number | string>>>
}) {
  return (
    <div className="product-grid">
      {props.products.map((product) => (
        <article className="product-card" key={product.id}>
          <button className="product-image" onClick={() => props.onProduct(product)} aria-label={`View ${product.name}`}>
            <img src={product.image} alt={product.name} loading="lazy" onError={handleProductImageError} />
            {product.badge && <span className="fresh-badge">{product.badge}</span>}
          </button>
          <button
            className={`favourite-button ${props.favourites.includes(product.id) ? 'active' : ''}`}
            onClick={() => props.setFavourites((current) => current.includes(product.id)
              ? current.filter((id) => id !== product.id)
              : [...current, product.id])}
            aria-label={props.favourites.includes(product.id) ? `Remove ${product.name} from favourites` : `Add ${product.name} to favourites`}
            aria-pressed={props.favourites.includes(product.id)}
          ><Heart size={17} fill={props.favourites.includes(product.id) ? 'currentColor' : 'none'} /></button>
          <div className="product-details">
            <button className="product-name" onClick={() => props.onProduct(product)}>{product.name}</button>
            <small>{stores.find((store) => store.id === product.storeId)?.name}</small>
            <div className="product-row">
              <strong>{gh(product.price)} <span>/ {product.unit}</span></strong>
              <button className="add-button" onClick={() => props.addToCart(product)} aria-label={`Add ${product.name}`}>
                <Plus size={18} />
              </button>
            </div>
          </div>
        </article>
      ))}
    </div>
  )
}

function ShopPage(props: {
  products: Product[]
  stores: StoreType[]
  categoryOptions: Array<{ name: string; count: number }>
  search: string
  setSearch: (value: string) => void
  category: string
  setCategory: (value: string) => void
  browseMode: 'Vegetables' | 'Stores' | 'Wholesale'
  setBrowseMode: (value: 'Vegetables' | 'Stores' | 'Wholesale') => void
  onProduct: (product: Product) => void
  onStore: (store: StoreType) => void
  addToCart: (product: Product) => void
  favourites: Array<number | string>
  setFavourites: Dispatch<SetStateAction<Array<number | string>>>
}) {
  const [sortOrder, setSortOrder] = useState<'popular' | 'low' | 'high' | 'rating'>('popular')
  const sortedProducts = useMemo(() => [...props.products].sort((a, b) => {
    if (sortOrder === 'low') return a.price - b.price
    if (sortOrder === 'high') return b.price - a.price
    return b.rating - a.rating
  }), [props.products, sortOrder])

  return (
    <main className="shop-page">
      <div className="shop-toolbar">
        <div className="shop-search">
          <Search size={19} />
          <input value={props.search} onChange={(event) => props.setSearch(event.target.value)} placeholder="Search vegetables or stores" />
        </div>
        <button className="filter-button" disabled title="Filtering is not available in this preview" aria-label="Filters are not available in this preview"><SlidersHorizontal size={17} /> Filters</button>
      </div>
      <div className="browse-toggle">
        {(['Vegetables', 'Stores', 'Wholesale'] as const).map((mode) => (
          <button key={mode} className={props.browseMode === mode ? 'active' : ''} onClick={() => props.setBrowseMode(mode)}>{mode}</button>
        ))}
      </div>
      {props.browseMode === 'Vegetables' ? (
        <>
          <div className="category-pills">
            <button className={props.category === 'All' ? 'active' : ''} onClick={() => props.setCategory('All')}>All</button>
            {props.categoryOptions.map((item) => (
              <button key={item.name} className={props.category === item.name ? 'active' : ''} onClick={() => props.setCategory(item.name)}>
                <span className="category-pill-icon"><CategoryIcon name={item.name} size={16} /></span>{item.name}
              </button>
            ))}
          </div>
          <div className="results-heading">
            <strong>{props.products.length} fresh items</strong>
            <select aria-label="Sort products" value={sortOrder} onChange={(event) => setSortOrder(event.target.value as typeof sortOrder)}>
              <option value="popular">Recommended</option>
              <option value="low">Price: low to high</option>
              <option value="high">Price: high to low</option>
              <option value="rating">Best rated</option>
            </select>
          </div>
          {props.products.length ? (
            <ProductRail
              products={sortedProducts}
              onProduct={props.onProduct}
              addToCart={props.addToCart}
              favourites={props.favourites}
              setFavourites={props.setFavourites}
            />
          ) : (
            <div className="empty-state"><ShoppingBasket size={42} /><h3>No vegetables found</h3><p>Try a local name or another category.</p></div>
          )}
        </>
      ) : props.browseMode === 'Wholesale' ? (
        <WholesaleCatalog products={props.products} onProduct={props.onProduct} addToCart={props.addToCart} />
      ) : (
        <div className="store-grid">
          {props.stores.map((store) => (
            <button className="store-card" key={store.id} onClick={() => props.onStore(store)}>
              <div className="store-cover" style={{ '--store-accent': store.accent } as CSSProperties}><img src="/images/organic.webp" alt="" width="700" height="500" loading="lazy" /></div>
              <div className="store-info">
                <div><strong>{store.name}</strong>{store.verified && <ShieldCheck size={16} />}</div>
                <p>{store.location}</p>
                <small><Star size={13} fill="currentColor" /> {store.rating} · {store.type}</small>
              </div>
            </button>
          ))}
        </div>
      )}
    </main>
  )
}

function wholesalePrice(product: Product, quantity: number) {
  if (quantity >= 50) return product.price * 0.72
  if (quantity >= 10) return product.price * 0.82
  if (quantity >= 1) return product.price * 0.9
  return product.price
}

function WholesaleCatalog(props: {
  products: Product[]
  onProduct: (product: Product) => void
  addToCart: (product: Product) => void
}) {
  const [approved, setApproved] = useState(false)
  const [quoteOpen, setQuoteOpen] = useState(false)
  return (
    <section className="wholesale-catalog">
      <div className="wholesale-banner">
        <div><h2>Business pricing, without the market stress</h2><p>Sample wholesale listings; buyer approval and bulk pricing are not connected in this preview.</p></div>
        <button className={approved ? 'secondary-button' : 'primary-button'} onClick={() => setApproved((value) => !value)}>
          {approved ? 'Hide sample pricing' : 'Preview wholesale pricing'}
        </button>
      </div>
      {approved && (
        <div className="tier-guide">
          <strong>Volume tiers</strong>
          <span>1–9 units · 10% off</span><span>10–49 · 18% off</span><span>50+ · 28% off</span>
        </div>
      )}
      <div className="wholesale-grid">
        {props.products.slice(0, 12).map((product) => (
          <article className="wholesale-card" key={product.id}>
            <button onClick={() => props.onProduct(product)}><img src={product.image} alt={product.name} onError={handleProductImageError} /><div><strong>{product.name}</strong><small>MOQ 1 crate · in stock {product.stock}</small></div></button>
            <div className="wholesale-price">
              <span>{approved ? gh(wholesalePrice(product, 10)) : gh(product.price)}<small> / {product.unit}</small></span>
              <button className="add-button" onClick={() => props.addToCart(product)}><Plus /></button>
            </div>
          </article>
        ))}
      </div>
      <button className="quote-float" onClick={() => setQuoteOpen(true)}><MessageCircle size={18} /> Request a quote</button>
      {quoteOpen && <QuoteModal close={() => setQuoteOpen(false)} />}
    </section>
  )
}

function QuoteModal(props: { close: () => void }) {
  const [sent, setSent] = useState(false)
  const dialogRef = useDialogFocus<HTMLDivElement>(props.close, false)
  return (
    <div className="quote-modal" role="dialog" aria-modal="false" aria-labelledby="quote-modal-title" ref={dialogRef} tabIndex={-1}>
      <button className="modal-close" onClick={props.close} aria-label="Close quote preview"><X /></button>
      <h3 id="quote-modal-title">Request a custom quote</h3>
      <p className="estimate-note">Quote requests are not connected; nothing will be sent to a vendor.</p>
      {sent ? (
        <div className="preview-confirmation" role="status"><strong>Request preview ready</strong><p>No quote was sent. Connect a wholesale service to receive vendor replies.</p></div>
      ) : (
        <form onSubmit={(event) => { event.preventDefault(); setSent(true) }}>
          <label>Vegetables<input required placeholder="Tomatoes, garden eggs..." /></label>
          <label>Quantity & unit<input required placeholder="20 crates" /></label>
          <label>Needed by<input type="date" required /></label>
          <label>Delivery area<select><option>Accra</option><option>Tema</option><option>Kumasi</option></select></label>
          <button className="primary-button" type="submit">Preview quote request</button>
        </form>
      )}
    </div>
  )
}

function CartPage(props: {
  cart: CartItem[]
  updateQuantity: (productId: number | string, delta: number) => void
  subtotal: number
  navigate: (view: View) => void
}) {
  if (!props.cart.length) {
    return (
      <main className="center-page">
        <div className="empty-state large"><ShoppingBasket size={64} /><h2>Your basket is empty</h2><p>Add fresh vegetables to start an order.</p>
          <button className="primary-button" onClick={() => props.navigate('shop')}>Browse vegetables</button>
        </div>
      </main>
    )
  }
  const storeIds = [...new Set(props.cart.map((item) => item.product.storeId))]
  const storeCount = storeIds.length
  const deliveryTotal = calculateDeliveryFee(DEFAULT_DELIVERY_AREA, DEFAULT_DELIVERY_DISTANCE_KM, {}).total * storeCount
  const orderTotal = props.subtotal + deliveryTotal + SERVICE_FEE
  return (
    <main className="checkout-layout cart-page">
      <section>
        <div className="page-title"><button className="icon-button" onClick={() => props.navigate('shop')} aria-label="Continue shopping"><ArrowLeft /></button><div><h1>My basket</h1></div></div>
        {storeIds.map((storeId) => {
          const store = stores.find((item) => item.id === storeId)!
          const items = props.cart.filter((item) => item.product.storeId === storeId)
          return (
            <div className="cart-store" key={storeId}>
              <div className="cart-store-heading"><Store size={18} /><strong>{store.name}</strong><span>Separate delivery</span></div>
              {items.map((item) => (
                <div className="cart-item" key={item.product.id}>
                  <img src={item.product.image} alt={item.product.name} onError={handleProductImageError} />
                  <div className="cart-item-copy"><strong>{item.product.name}</strong><small>{gh(item.product.price)} / {item.product.unit}</small>
                    <label>Substitution
                      <select aria-label={`Substitution for ${item.product.name}`}><option>Allow substitute</option><option>Refund if unavailable</option></select>
                    </label>
                  </div>
                  <div className="quantity-stepper">
                    <button aria-label={`Remove one ${item.product.name}`} onClick={() => props.updateQuantity(item.product.id, -1)}><Minus size={15} /></button>
                    <span>{item.quantity}</span>
                    <button aria-label={`Add one ${item.product.name}`} onClick={() => props.updateQuantity(item.product.id, 1)}><Plus size={15} /></button>
                  </div>
                </div>
              ))}
            </div>
          )
        })}
      </section>
      <aside className="order-summary">
        <h3>Order summary</h3>
        <div><span>Items subtotal</span><strong>{gh(props.subtotal)}</strong></div>
        <div><span>Estimated delivery · {DEFAULT_DELIVERY_AREA} × {storeCount}</span><strong>{gh(deliveryTotal)}</strong></div>
        <p className="estimate-note">Preview estimate; actual fees depend on seller and delivery address.</p>
        <div><span>Service fee</span><strong>{gh(SERVICE_FEE)}</strong></div>
        <div className="summary-total"><span>Estimated total</span><strong>{gh(orderTotal)}</strong></div>
        <button className="checkout-button" onClick={() => props.navigate('checkout')}>Proceed to checkout</button>
      </aside>
    </main>
  )
}

function CheckoutPage(props: {
  cart: CartItem[]
  subtotal: number
  storeCount: number
  navigate: (view: View) => void
}) {
    const [payment, setPayment] = useState('MoMo')
    const [address, setAddress] = useState('')
    const [area, setArea] = useState(DEFAULT_DELIVERY_AREA)
    const [landmark, setLandmark] = useState('')
    const [error, setError] = useState('')
    const [previewComplete, setPreviewComplete] = useState(false)
    const [heavy, setHeavy] = useState(false)
    const [peak, setPeak] = useState(false)
    const [rain, setRain] = useState(false)
    const fees = calculateDeliveryFee(area, DEFAULT_DELIVERY_DISTANCE_KM, { heavy, peak, rain })
    const deliveryTotal = fees.total * props.storeCount
    const total = props.subtotal + deliveryTotal + SERVICE_FEE

    const submit = (event: FormEvent) => {
      event.preventDefault()
      if (!address.trim()) {
        setError('Enter a delivery address to preview your estimate.')
        return
      }
      setError('')
      setPreviewComplete(true)
    }

    if (!props.cart.length) {
      return (
        <main className="center-page">
          <div className="empty-state large"><ShoppingBasket size={56} /><h1>Your basket is empty</h1><p>Add produce before previewing checkout.</p>
            <button className="primary-button" onClick={() => props.navigate('shop')}>Browse vegetables</button>
          </div>
        </main>
      )
    }

    return (
      <main className="checkout-layout">
        <form className="checkout-form" onSubmit={submit} noValidate>
          <div className="page-title"><button type="button" className="icon-button" onClick={() => props.navigate('cart')} aria-label="Back to basket"><ArrowLeft /></button><div><h1>Delivery & payment</h1></div></div>
          <div className="preview-notice checkout-preview" role="note">
            <strong>Checkout preview only</strong>
            <span>No order will be sent and no payment will be taken.</span>
          </div>
          {error && <div className="form-error" role="alert"><AlertCircle size={18} /> {error}</div>}
          <section className="form-card">
            <h3><MapPin size={19} /> Delivery address</h3>
            <label>Delivery address
              <input value={address} onChange={(event) => { setAddress(event.target.value); setPreviewComplete(false) }} placeholder="House number or GhanaPostGPS" />
            </label>
            <div className="form-grid">
              <label>Area / neighbourhood
                <select value={area} onChange={(event) => { setArea(event.target.value); setPreviewComplete(false) }}>
                  {deliveryZones.map((item) => <option key={item.id} value={item.name}>{item.name}</option>)}
                </select>
              </label>
              <label>Nearest landmark
                <input value={landmark} onChange={(event) => setLandmark(event.target.value)} placeholder="Opposite the pharmacy" />
              </label>
            </div>
            <button type="button" className="secondary-button" onClick={() => { setAddress('East Legon, GA-123-4567'); setPreviewComplete(false) }}><LocateFixed size={17} /> Fill sample address</button>
          </section>
          <section className="form-card">
            <h3><Clock3 size={19} /> Delivery time</h3>
            <div className="option-grid">
              <label className="option-card active"><input type="radio" name="time" checked readOnly /><strong>ASAP estimate</strong><small>30–45 mins · sample</small></label>
              <label className="option-card disabled"><input type="radio" name="time" disabled /><strong>Schedule</strong><small>Not available in preview</small></label>
              <label className="option-card disabled"><input type="radio" name="time" disabled /><strong>Store pickup</strong><small>Not available in preview</small></label>
            </div>
            <div className="surcharge-row">
              <label><input type="checkbox" checked={heavy} onChange={(event) => { setHeavy(event.target.checked); setPreviewComplete(false) }} /> Heavy/bulk order</label>
              <label><input type="checkbox" checked={peak} onChange={(event) => { setPeak(event.target.checked); setPreviewComplete(false) }} /> Peak hour</label>
              <label><input type="checkbox" checked={rain} onChange={(event) => { setRain(event.target.checked); setPreviewComplete(false) }} /> Rain</label>
            </div>
          </section>
          <section className="form-card">
            <h3><WalletCards size={19} /> Payment method</h3>
            <div className="payment-options">
              {[
                ['MoMo', 'MTN / Telecel / AT'],
                ['Card', 'Visa or Mastercard'],
                ['Cash on delivery', 'Pay when it arrives'],
              ].map(([name, detail]) => (
                <button type="button" key={name} className={payment === name ? 'active' : ''} aria-pressed={payment === name} onClick={() => setPayment(name)}>
                  <span>{name === 'Cash on delivery' ? <WalletCards /> : <CreditCard />}</span><div><strong>{name}</strong><small>{detail}</small></div>{payment === name && <Check size={18} />}
                </button>
              ))}
            </div>
            <p className="estimate-note">Payment options are examples only and are not connected to a provider.</p>
          </section>
          <button className="checkout-button">Preview order · {gh(total)}</button>
          {previewComplete && <p className="preview-confirmation" role="status">Estimate ready. No order was sent, payment was not taken, and your basket is unchanged.</p>}
        </form>
        <aside className="order-summary sticky">
          <h3>Order summary</h3>
          <div><span>Items subtotal</span><strong>{gh(props.subtotal)}</strong></div>
          <div><span>{area} base fee × {props.storeCount}</span><strong>{gh(fees.zoneFee * props.storeCount)}</strong></div>
          {fees.distanceFee > 0 && <div><span>Distance × {props.storeCount}</span><strong>{gh(fees.distanceFee * props.storeCount)}</strong></div>}
          {fees.heavyFee > 0 && <div><span>Heavy/bulk × {props.storeCount}</span><strong>{gh(fees.heavyFee * props.storeCount)}</strong></div>}
          {fees.peakFee > 0 && <div><span>Peak-hour × {props.storeCount}</span><strong>{gh(fees.peakFee * props.storeCount)}</strong></div>}
          {fees.rainFee > 0 && <div><span>Rain × {props.storeCount}</span><strong>{gh(fees.rainFee * props.storeCount)}</strong></div>}
          <p className="estimate-note">Delivery is estimated separately for each seller.</p>
          <div><span>Service fee</span><strong>{gh(SERVICE_FEE)}</strong></div>
          <div className="summary-total"><span>Estimated total</span><strong>{gh(total)}</strong></div>
        </aside>
      </main>
    )
  }

  function ProductModal(props: {
    product: Product
    store: StoreType
    addToCart: (product: Product) => void
    close: () => void
    favourite: boolean
    toggleFavourite: () => void
    onStore: (store: StoreType) => void
  }) {
    const [quantity, setQuantity] = useState(1)
    const [unit, setUnit] = useState(props.product.unit)
    const dialogRef = useDialogFocus<HTMLElement>(props.close)
    return (
      <div className="modal-backdrop" role="presentation" onMouseDown={(event) => event.target === event.currentTarget && props.close()}>
        <section className="product-modal" role="dialog" aria-modal="true" aria-labelledby="product-modal-title" ref={dialogRef} tabIndex={-1}>
          <button className="modal-close" onClick={props.close} aria-label="Close product details"><X /></button>
          <div className="product-modal-image"><img src={props.product.image} alt={props.product.name} onError={handleProductImageError} />{props.product.badge && <span className="fresh-badge">{props.product.badge}</span>}</div>
          <div className="product-modal-copy">
            <h1 id="product-modal-title">{props.product.name}</h1>
            <p className="product-category">{props.product.category}</p>
            <p className="aliases">Also known as: {props.product.aliases.join(', ')}</p>
            <div className="modal-rating"><Star size={16} fill="currentColor" /> {props.product.rating} <span>Sample rating</span></div>
            <button className="seller-line" onClick={() => props.onStore(props.store)}>
              <span className="seller-avatar">{props.store.name.slice(0, 1)}</span>
              <div><strong>{props.store.name}</strong><small>{props.store.location}{props.store.verified && <> · <ShieldCheck size={13} /> Verified seller</>}</small></div><ChevronRight size={18} />
            </button>
            <div className="unit-row">
              <label>Unit<select value={unit} onChange={(event) => setUnit(event.target.value)}><option>{props.product.unit}</option><option>Kilo</option><option>Half kilo</option><option>Basket</option><option>Bunch</option></select></label>
              <div><small>Price</small><strong>{gh(props.product.price)}</strong></div>
            </div>
            <div className="nutrition"><strong>Keep it fresh</strong><p>Store in a cool, ventilated place. Harvested within 24 hours for selected orders.</p></div>
            <div className="modal-actions">
              <button className={`favourite-large ${props.favourite ? 'active' : ''}`} onClick={props.toggleFavourite} aria-pressed={props.favourite} aria-label={props.favourite ? `Remove ${props.product.name} from favourites` : `Add ${props.product.name} to favourites`}><Heart fill={props.favourite ? 'currentColor' : 'none'} /></button>
              <div className="quantity-stepper modal-stepper"><button aria-label={`Remove one ${props.product.name}`} onClick={() => setQuantity((value) => Math.max(1, value - 1))}><Minus /></button><span>{quantity}</span><button aria-label={`Add one ${props.product.name}`} onClick={() => setQuantity((value) => value + 1)}><Plus /></button></div>
              <button className="add-to-cart" onClick={() => { for (let i = 0; i < quantity; i++) props.addToCart(props.product); props.close() }}>Add to basket · {gh(props.product.price * quantity)}</button>
            </div>
          </div>
        </section>
      </div>
    )
  }

  function StoreModal(props: {
    store: StoreType
    products: Product[]
    close: () => void
    onProduct: (product: Product) => void
    addToCart: (product: Product) => void
  }) {
    const storeProducts = props.products.filter((product) => product.storeId === props.store.id).slice(0, 8)
    const dialogRef = useDialogFocus<HTMLElement>(props.close)
    return (
      <div className="modal-backdrop" role="presentation" onMouseDown={(event) => event.target === event.currentTarget && props.close()}>
        <section className="store-modal" role="dialog" aria-modal="true" aria-labelledby="store-modal-title" ref={dialogRef} tabIndex={-1}>
          <button className="modal-close" onClick={props.close} aria-label="Close store details"><X /></button>
          <div className="store-modal-banner" style={{ '--store-accent': props.store.accent } as CSSProperties}><img src="/images/organic.webp" alt="" width="700" height="500" /></div>
          <div className="store-modal-heading">
            <div><h1 id="store-modal-title">{props.store.name}</h1><p><MapPin size={15} /> {props.store.location} · <Star size={15} fill="currentColor" /> {props.store.rating}</p></div>
            {props.store.verified && <span className="verified-badge"><ShieldCheck size={16} /> Verified</span>}
          </div>
          <div className="store-meta"><span><Clock3 size={16} /> Open until 7:00 PM</span><span><Truck size={16} /> Delivers to {props.store.deliveryArea.join(', ')}</span></div>
          <h3>Available today</h3>
          <div className="store-product-list">
            {storeProducts.length ? storeProducts.map((product) => (
              <article key={product.id}>
                <button onClick={() => props.onProduct(product)}><img src={product.image} alt={product.name} onError={handleProductImageError} /><span><strong>{product.name}</strong><small>{gh(product.price)} / {product.unit}</small></span></button>
                <button className="add-button" onClick={() => props.addToCart(product)}><Plus /></button>
              </article>
            )) : <div className="empty-state"><p>Fresh stock will appear here when the store updates its catalogue.</p></div>}
          </div>
        </section>
      </div>
    )
  }

  function TrackingPage() {
    const stages = ['Order placed', 'Accepted by store', 'Being packed', 'Ready for pickup', 'Picked up by rider', 'On the way', 'Delivered']
    const [view, setView] = useState<'progress' | 'text'>('progress')
    const [sent, setSent] = useState(false)
    const [locationMessage, setLocationMessage] = useState('')
    const [contactMessage, setContactMessage] = useState('')
    const [landmarkStep, setLandmarkStep] = useState(0)
    useEffect(() => {
      const timer = window.setInterval(() => setLandmarkStep((step) => (step + 1) % trackingLandmarkUpdates.length), 7000)
      return () => window.clearInterval(timer)
    }, [])
    return (
      <main className="tracking-page">
        <div className="page-title"><div><h1>Track your order</h1><p className="estimate-note">Demo tracking details; no live order is attached.</p></div><span className="status-chip">Demo status</span></div>
        <div className="tracking-tabs"><button className={view === 'progress' ? 'active' : ''} onClick={() => setView('progress')}>Progress</button><button className={view === 'text' ? 'active' : ''} onClick={() => setView('text')}>Text location</button></div>
        {view === 'progress' ? (
          <div className="tracking-layout">
            <section className="map-card">
              <div className="map-grid"><span className="map-road road-a">Spintex Road</span><span className="map-road road-b">Madina Road</span><div className="rider-pin"><Bike size={22} /></div><div className="destination-pin"><House size={18} /></div></div>
              <div className="map-footer"><div><strong>{12 - landmarkStep * 3} minutes away</strong><small>{trackingLandmarkUpdates[landmarkStep]}</small></div><button onClick={() => {
                if (!navigator.clipboard) {
                  setLocationMessage('Clipboard access is unavailable. Select the location text to copy it.')
                  return
                }
                void navigator.clipboard.writeText(trackingLandmarkUpdates[landmarkStep]).then(
                  () => setLocationMessage('Sample location copied.'),
                  () => setLocationMessage('Could not access the clipboard. Select the location text to copy it.'),
                )
              }}><Navigation size={17} /> Copy sample location</button></div>
              {locationMessage && <p className="tracking-copy-status" role="status">{locationMessage}</p>}
            </section>
            <aside className="tracking-info">
              <div className="rider-card"><div className="rider-avatar">K</div><div><strong>Kofi Mensah</strong><small>Demo rider · sample ID</small></div><button className="rider-action" type="button" onClick={() => setContactMessage('Rider calls are not connected in this preview.')} aria-label="Call demo rider (preview only)"><Phone /></button><button className="rider-action" type="button" onClick={() => setContactMessage('Rider messages are not connected in this preview.')} aria-label="Message demo rider (preview only)"><MessageCircle /></button></div>
              {contactMessage && <p className="tracking-copy-status" role="status">{contactMessage}</p>}
              <div className="status-timeline">
                {stages.map((stage, index) => (
                  <div className={index <= 5 ? 'done' : ''} key={stage}><span>{index < 5 ? <Check size={13} /> : index + 1}</span><div><strong>{stage}</strong>{index === 5 && <small>About 12 minutes</small>}</div></div>
                ))}
              </div>
            </aside>
          </div>
        ) : (
          <section className="text-location">
            <div className="current-location"><LocateFixed size={24} /><div><span>Current text location</span><strong>{trackingLandmarkUpdates[landmarkStep]}</strong></div></div>
            <button className="secondary-button" onClick={() => setSent(true)}>{sent ? 'Preview only. No update sent.' : 'Preview update request'}</button>
            <div className="text-timeline">
              <p><strong>5:42 PM</strong> Rider is on the way via Spintex Road.</p>
              <p><strong>5:31 PM</strong> Rider picked up 3 items from Green Valley Farm.</p>
              <p><strong>5:16 PM</strong> Your order is ready for pickup.</p>
            </div>
          </section>
        )}
      </main>
    )
  }

  function AccountPage(props: {
    signedIn: boolean
    onSignIn: () => void
    navigate: (view: View) => void
    notify: (text: string) => void
  }) {
    const notifyPreview = (action: string) => props.notify(`Demo account preview: ${action} is not connected; no changes were saved.`)
    if (!props.signedIn) {
      return <main className="center-page"><div className="auth-empty"><CircleUserRound size={58} /><h1>Sign in to manage your account</h1><p>View orders, save addresses and favourite fresh vegetables.</p><button className="primary-button" onClick={props.onSignIn}>Sign in or create account</button></div></main>
    }
    return (
      <main className="account-page">
        <div className="preview-notice" role="note"><strong>Demo account</strong><span>Profile, address and payment changes are not saved.</span></div>
        <div className="account-profile"><div>AK</div><div><h1>Akosua Mensah</h1><p>024 123 4567</p></div></div>
        <div className="account-grid">
          <button onClick={() => props.navigate('tracking')}><PackageCheck /><strong>My orders</strong><small>Active and past orders</small></button>
          <button onClick={() => notifyPreview('Address management')}><MapPin /><strong>Addresses</strong><small>East Legon and Madina</small></button>
          <button onClick={() => notifyPreview('Payment preferences')}><CreditCard /><strong>Payments</strong><small>MoMo, card and COD</small></button>
          <button onClick={() => notifyPreview('Favourite management')}><Heart /><strong>Favourites</strong><small>Your saved vegetables</small></button>
          <button onClick={() => notifyPreview('Standing orders')}><PackageCheck /><strong>Standing orders</strong><small>Weekly vegetables · Active</small></button>
          <button onClick={() => notifyPreview('Invoice downloads')}><ReceiptText /><strong>Invoices</strong><small>Download receipts and invoices</small></button>
          <button onClick={() => notifyPreview('Referral rewards')}><Users /><strong>Referral</strong><small>FRESH-AKOSUA · 15% credit</small></button>
          <button onClick={() => props.navigate('shop')}><Leaf /><strong>Subscriptions</strong><small>Browse weekly vegetable boxes</small></button>
        </div>
      </main>
    )
  }

  function AuthModal(props: { close: () => void; onSignedIn: () => void }) {
    const [step, setStep] = useState<'phone' | 'otp'>('phone')
    const [phone, setPhone] = useState('')
    const [otp, setOtp] = useState('')
    const [error, setError] = useState('')
    const dialogRef = useDialogFocus<HTMLElement>(props.close)
    const sendCode = (event: FormEvent) => {
      event.preventDefault()
      if (!/^0\d{9}$/.test(phone.replace(/\s/g, ''))) {
        setError('Enter a valid 10-digit Ghana phone number.')
        return
      }
      setError('')
      setStep('otp')
    }
    const verify = (event: FormEvent) => {
      event.preventDefault()
      if (otp !== '123456') {
        setError('Demo verification code is 123456.')
        return
      }
      props.onSignedIn()
    }
    return (
      <div className="modal-backdrop" role="presentation" onMouseDown={(event) => event.target === event.currentTarget && props.close()}>
        <section className="auth-modal" role="dialog" aria-modal="true" aria-labelledby="auth-modal-title" ref={dialogRef} tabIndex={-1}>
          <button className="modal-close" onClick={props.close} aria-label="Close sign-in preview"><X /></button>
          <img src="/freshroots-basket-icon.svg" alt="" />
          <h1 id="auth-modal-title">{step === 'phone' ? 'Welcome to FreshRoots' : 'Verify your number'}</h1>
          <p>{step === 'phone' ? 'Preview sign-in only; no SMS will be sent.' : `Demo code for ${phone}: 123456.`}</p>
          {error && <div className="form-error" role="alert"><AlertCircle size={17} /> {error}</div>}
          {step === 'phone' ? (
            <form onSubmit={sendCode}>
              <label>Phone number<input required value={phone} onChange={(event) => setPhone(event.target.value)} inputMode="tel" placeholder="024 123 4567" /></label>
              <button className="primary-button" type="submit">Continue to demo code</button>
            </form>
          ) : (
            <form onSubmit={verify}>
              <label>6-digit code<input value={otp} onChange={(event) => setOtp(event.target.value)} inputMode="numeric" placeholder="123456" /></label>
              <button className="primary-button" type="submit">Verify & continue</button>
              <button type="button" className="text-button" onClick={() => setStep('phone')}>Change phone number</button>
            </form>
          )}
          <button className="google-button" type="button" onClick={() => setError('Google sign-in is not connected in this preview.')}>Continue with Google</button>
        </section>
      </div>
    )
  }

  function Dashboard(props: {
    role: Role
    setRole: (role: Role) => void
    view: View
    navigate: (view: View) => void
    notify: (text: string) => void
  }) {
    const defaultTab = props.role === 'Rider' ? 'Jobs' : props.role === 'Admin' ? 'Stores' : 'Overview'
    const [tabSelection, setTabSelection] = useState({ role: props.role, tab: defaultTab })
    const tab = tabSelection.role === props.role ? tabSelection.tab : defaultTab
    const [online, setOnline] = useState(true)
    const isPreviewWorkspace = props.role === 'Vendor' || props.role === 'Rider'
    const notifyDemo = (_message: string) => props.notify('Demo workspace only: this action is not connected; nothing was saved or sent.')

    const navItems = props.role === 'Vendor'
      ? [['Overview', LayoutDashboard], ['Orders', Package], ['Products', ShoppingBasket], ['Quotes', MessageCircle], ['Standing Orders', PackageCheck], ['Payouts', WalletCards], ['Reviews', Star]]
      : props.role === 'Rider'
        ? [['Jobs', Bike], ['Earnings', WalletCards], ['Navigation', Navigation], ['Profile', UserRound]]
        : [['Stores', Store], ['Products', ShoppingBasket]]

    return (
      <main className="dashboard-shell">
        <aside className="dashboard-sidebar">
          <div className="role-switch" role="group" aria-label="Choose a workspace">
            <span>Workspace</span>
            {(['Shopper', 'Vendor', 'Rider'] as Role[]).map((role) => (
              <button key={role} className={props.role === role ? 'active' : ''} onClick={() => props.setRole(role)}>{role}</button>
            ))}
          </div>
          <nav>
            {navItems.map(([label, Icon]) => (
              <button key={String(label)} className={tab === label ? 'active' : ''} onClick={() => setTabSelection({ role: props.role, tab: String(label) })}>
                <Icon size={18} /> {String(label)}
              </button>
            ))}
          </nav>
        </aside>
        <section className="dashboard-main">
          <div className="dashboard-top">
            <div><h1>{tab}</h1>{isPreviewWorkspace && <p className="workspace-label">Demo workspace</p>}</div>
            {props.role === 'Rider' && <button className={`online-toggle ${online ? 'active' : ''}`} onClick={() => setOnline((value) => !value)}><span /> {online ? 'Online' : 'Offline'}</button>}
            {props.role === 'Vendor' && <button className="primary-button small" onClick={() => notifyDemo('Add product')}><Plus size={17} /> Add product</button>}
          </div>
          {isPreviewWorkspace && <div className="preview-notice dashboard-demo-notice" role="note"><strong>Sample data only</strong><span>These controls are demonstrations; updates are not saved or sent.</span></div>}
          {props.role === 'Vendor' ? (
            tab === 'Orders' ? <VendorOrders notify={notifyDemo} /> :
            tab === 'Products' ? <VendorProducts notify={notifyDemo} /> :
            tab === 'Quotes' ? <VendorQuotes notify={notifyDemo} /> :
            tab === 'Standing Orders' ? <StandingOrders notify={notifyDemo} /> :
            tab === 'Payouts' ? <VendorPayouts notify={notifyDemo} /> :
            <VendorOverview tab={tab} notify={notifyDemo} />
          ) : props.role === 'Rider' ? (
            <RiderDashboard tab={tab} online={online} notify={notifyDemo} />
          ) : (
            <AdminConsole tab={tab} />
          )}
        </section>
      </main>
    )
  }

  function VendorOverview(props: { tab: string; notify: (text: string) => void }) {
    return (
      <>
        <div className="metric-grid">
          <article><span>Today's orders</span><strong>18</strong><small>+12% today</small></article>
          <article><span>Sales</span><strong>GH₵1,840</strong><small>Gross revenue</small></article>
          <article><span>Low stock</span><strong>4</strong><small className="warning">Needs attention</small></article>
          <article><span>Available payout</span><strong>GH₵4,620</strong><small>Next Friday</small></article>
        </div>
        <div className="dashboard-columns">
          <section className="dashboard-card"><div className="card-heading"><h3>Recent orders</h3><button onClick={() => props.notify('All orders opened')}>View all</button></div>
            {['FR-2048', 'FR-2047', 'FR-2045'].map((id, index) => <div className="order-row" key={id}><span>{id}</span><strong>{['Akosua M.', 'Kwame O.', 'Ama K.'][index]}</strong><b>{['GH₵86', 'GH₵142', 'GH₵54'][index]}</b><button onClick={() => props.notify(`Order ${id} selected`)}>View</button></div>)}
          </section>
          <section className="dashboard-card"><h3>Top products</h3>{products.slice(0, 5).map((product, index) => <div className="stock-row" key={product.id}><img src={product.image} alt="" onError={handleProductImageError} /><strong>{product.name}</strong><span>{30 - index * 4} sold</span></div>)}</section>
        </div>
      </>
    )
  }

  function VendorOrders(props: { notify: (text: string) => void }) {
    const [statuses, setStatuses] = useState(['New', 'Packing', 'Ready'])
    return (
      <div className="dashboard-card">
        <div className="card-heading"><h3>Today's orders</h3><button onClick={() => props.notify('Packing slip downloaded')}><ReceiptText size={16} /> Packing slip</button></div>
        {statuses.map((status, index) => (
          <div className="vendor-order" key={status}>
            <div><strong>FR-{2048 - index}</strong><small>{['Akosua Mensah', 'Kwame Osei', 'Ama Boateng'][index]} · East Legon</small></div>
            <span className="status-chip">{status}</span>
            <select value={status} onChange={(event) => setStatuses((current) => current.map((item, i) => i === index ? event.target.value : item))}>
              <option>New</option><option>Accepted</option><option>Packing</option><option>Ready</option><option>Rejected</option>
            </select>
          </div>
        ))}
      </div>
    )
  }

  function VendorProducts(props: { notify: (text: string) => void }) {
    return (
      <div className="dashboard-card">
        <div className="card-heading"><h3>Catalogue</h3><button onClick={() => props.notify('CSV upload ready')}><Upload size={16} /> Bulk upload</button></div>
        {products.slice(0, 8).map((product) => (
          <div className="stock-row" key={product.id}><img src={product.image} alt="" onError={handleProductImageError} /><strong>{product.name}</strong><span>{gh(product.price)} / {product.unit}</span><b>{product.stock} in stock</b><button onClick={() => props.notify(`${product.name} editor opened`)}>Edit</button></div>
        ))}
      </div>
    )
  }

  function VendorQuotes(props: { notify: (text: string) => void }) {
    const [responded, setResponded] = useState(false)
    return (
      <div className="dashboard-card">
        <div className="card-heading"><h3>Wholesale quote requests</h3><span>1 open</span></div>
        <div className="quote-thread">
          <div><strong>Afia's Kitchen</strong><small>Needs 20 crates tomatoes and 10 bags onions</small></div>
          {responded ? (
            <div className="quote-message"><strong>Quote response preview</strong><p>GH₵1,450 · delivery to Osu · sample only; not sent</p></div>
          ) : (
            <form onSubmit={(event) => { event.preventDefault(); setResponded(true); props.notify('Quote response previewed') }}>
              <label>Quoted total GH₵<input required type="number" defaultValue="1450" /></label>
              <label>Delivery note<input required defaultValue="Delivery to Osu" /></label>
              <button className="primary-button" type="submit">Preview quote response</button>
            </form>
          )}
        </div>
      </div>
    )
  }

  function StandingOrders(props: { notify: (text: string) => void }) {
    const [paused, setPaused] = useState(false)
    return (
      <div className="dashboard-card">
        <div className="card-heading"><h3>Standing orders</h3><button onClick={() => props.notify('Standing-order editor opened')}><Plus size={16} /> New order</button></div>
        <div className="standing-order">
          <div><strong>Weekly Soup Supply</strong><small>Every Monday · 8 crates mixed vegetables</small></div>
          <span className={`status-chip ${paused ? '' : 'active'}`}>{paused ? 'Paused' : 'Active'}</span>
          <button onClick={() => setPaused((value) => !value)}>{paused ? 'Resume' : 'Pause'}</button>
          <button onClick={() => props.notify('Standing order edited')}>Edit</button>
        </div>
      </div>
    )
  }

  function VendorPayouts(props: { notify: (text: string) => void }) {
    return (
      <div className="dashboard-card">
        <div className="card-heading"><h3>Payout ledger</h3><button onClick={() => props.notify('Statement downloaded')}><ReceiptText size={16} /> Download statement</button></div>
        {['GH₵1,840 payout pending', 'GH₵4,620 paid · Friday', 'GH₵3,180 paid · previous Friday'].map((item) => (
          <div className="stock-row payout-row" key={item}><WalletCards /><strong>{item}</strong><b>Commission deducted</b></div>
        ))}
      </div>
    )
  }

  function RiderDashboard(props: { tab: string; online: boolean; notify: (text: string) => void }) {
    const [accepted, setAccepted] = useState(false)
    const [cashCollected, setCashCollected] = useState(false)
    const [confirmationCode, setConfirmationCode] = useState('')
    if (props.tab !== 'Jobs') {
      return <div className="dashboard-card"><h3>{props.tab}</h3><div className="empty-state"><p>This section is a preview and is not connected yet.</p></div></div>
    }
    return (
      <div className="rider-job-grid">
        <section className="dashboard-card rider-job">
          <div className="card-heading"><h3>Available job</h3><span className="status-chip">GH₵18 delivery</span></div>
          <div className="job-route"><div><small>Pickup</small><strong>Green Valley Farm</strong><p>Aburi road, 8.4 km</p></div><ChevronRight /><div><small>Drop-off</small><strong>East Legon</strong><p>Near Coca-Cola Roundabout</p></div></div>
          <div className="map-card rider-map"><div className="map-grid"><div className="rider-pin"><Bike /></div><div className="destination-pin"><House /></div></div></div>
          {cashCollected ? (
            <div className="delivery-confirm">
              <label>4-digit shopper code
                <input
                  inputMode="numeric"
                  maxLength={4}
                  value={confirmationCode}
                  onChange={(event) => setConfirmationCode(event.target.value.replace(/\D/g, '').slice(0, 4))}
                  placeholder="4821"
                />
              </label>
              <button className="primary-button" disabled={confirmationCode !== '4821'} onClick={() => props.notify('Cash recorded and delivery confirmed')}><Check /> Confirm delivery</button>
            </div>
          ) : accepted ? (
            <button className="primary-button" onClick={() => setCashCollected(true)}><WalletCards /> Mark GH₵86 collected</button>
          ) : (
            <button className="primary-button" disabled={!props.online} onClick={() => setAccepted(true)}>Accept job</button>
          )}
        </section>
        <aside className="dashboard-card">
          <h3>Quick status</h3>
          {['I’m at the junction', 'I’m at your gate', 'I’m stuck in traffic', 'Please call me'].map((message) => (
            <button className="quick-message" key={message} onClick={() => props.notify(`Sent: ${message}`)}><MessageCircle size={17} /> {message}</button>
          ))}
          <div className="daily-earnings"><span>Today's earnings</span><strong>GH₵126.50</strong><small>7 completed jobs</small></div>
        </aside>
      </div>
    )
  }

