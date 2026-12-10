
import type * as React from "react";
import { useCallback, useEffect, useState } from "react";
import axios from "axios";
import { MapContainer, TileLayer, Marker, Popup } from "react-leaflet";
import {
  Store, MapPin, Tag, Ticket, ShieldCheck, LogOut, Search,
  RefreshCw, Plus, CheckCircle, Clock, User, Menu, X,
  LocateFixed, Gift, TrendingUp, ArrowRight, Sparkles,
  ShoppingBag, Building2, LockKeyhole, Mail, Phone,
  MapPinned, ChevronRight
} from "lucide-react";

const API_URL = import.meta.env.VITE_API_URL || "http://localhost:5000/api";
const api = axios.create({ baseURL: API_URL, timeout: 15000 });

api.interceptors.request.use(config => {
  const token = localStorage.getItem("dealbridge_token");
  if (token) config.headers.Authorization = `Bearer ${token}`;
  return config;
});

type Role = "CUSTOMER" | "BUSINESS_OWNER" | "ADMIN";
type UserData = {
  id: number; full_name: string; email: string;
  phone?: string | null; role: Role;
};
type Deal = {
  deal_id: number; title: string; description?: string;
  discount_type: string; discount_value?: number;
  business_id: number; business_name: string; address: string;
  city?: string; phone?: string; latitude: number; longitude: number;
  distance_km: number; expires_at: string;
};
type Business = {
  id: number; name: string; address: string;
  city?: string; verification_status: string;
};
type Coupon = {
  id: number; coupon_code: string; status: string;
  deal_title: string; business_name: string; address: string;
};
type Tab = "discover" | "coupons" | "business" | "deals" | "redeem" | "admin";

const defaultLocation: [number, number] = [20.9042, 74.7749];

function errorMessage(error: unknown): string {
  if (axios.isAxiosError(error))
    return error.response?.data?.message || error.message;
  return error instanceof Error ? error.message : "Something went wrong";
}

function App() {
  const [user, setUser] = useState<UserData | null>(() => {
    const saved = localStorage.getItem("dealbridge_user");
    return saved ? JSON.parse(saved) as UserData : null;
  });
  const [token, setToken] = useState(() => localStorage.getItem("dealbridge_token") || "");
  const [tab, setTab] = useState<Tab>("discover");
  const [mobileMenu, setMobileMenu] = useState(false);
  const [loading, setLoading] = useState(false);
  const [message, setMessage] = useState("");
  const [error, setError] = useState("");

  const [authMode, setAuthMode] = useState<"login" | "register">("login");
  const [authRole, setAuthRole] = useState<Role>("CUSTOMER");
  const [authName, setAuthName] = useState("");
  const [authEmail, setAuthEmail] = useState("");
  const [authPhone, setAuthPhone] = useState("");
  const [authPassword, setAuthPassword] = useState("");
  const [showPassword, setShowPassword] = useState(false);

  const [deals, setDeals] = useState<Deal[]>([]);
  const [coupons, setCoupons] = useState<Coupon[]>([]);
  const [businesses, setBusinesses] = useState<Business[]>([]);
  const [pendingBusinesses, setPendingBusinesses] = useState<Business[]>([]);
  const [pendingDeals, setPendingDeals] = useState<Record<string, unknown>[]>([]);
  const [stats, setStats] = useState<Record<string, number>>({});
  const [location, setLocation] = useState<[number, number]>(defaultLocation);
  const [radius, setRadius] = useState(5);
  const [searchText, setSearchText] = useState("");

  const [businessForm, setBusinessForm] = useState({
    name: "", categoryId: "1", description: "", phone: "",
    email: "", address: "", city: "", state: "", postalCode: ""
  });
  const [dealForm, setDealForm] = useState({
    businessId: "", title: "", description: "",
    discountType: "PERCENTAGE", discountValue: "10",
    terms: "", startsAt: "", expiresAt: "", totalClaimLimit: ""
  });
  const [redeemCode, setRedeemCode] = useState("");

  const notify = (text: string, isError = false) => {
    setMessage(isError ? "" : text);
    setError(isError ? text : "");
  };

  const saveSession = (newToken: string, newUser: UserData) => {
    localStorage.setItem("dealbridge_token", newToken);
    localStorage.setItem("dealbridge_user", JSON.stringify(newUser));
    setToken(newToken);
    setUser(newUser);
    setTab(newUser.role === "CUSTOMER" ? "discover" :
      newUser.role === "BUSINESS_OWNER" ? "business" : "admin");
  };

  const logout = () => {
    localStorage.removeItem("dealbridge_token");
    localStorage.removeItem("dealbridge_user");
    setToken("");
    setUser(null);
    setDeals([]);
    setCoupons([]);
    setBusinesses([]);
    setTab("discover");
  };

  const authenticate = async (event: React.FormEvent) => {
    event.preventDefault();
    setLoading(true);
    notify("");
    try {
      const response = authMode === "register"
        ? await api.post("/auth/register", {
            fullName: authName, email: authEmail, phone: authPhone,
            password: authPassword, role: authRole
          })
        : await api.post("/auth/login", {
            email: authEmail, password: authPassword
          });

      const account = response.data.user;
      saveSession(response.data.token, {
        id: account.id,
        full_name: account.full_name,
        email: account.email,
        phone: account.phone,
        role: account.role
      });
      notify(response.data.message);
    } catch (err) {
      notify(errorMessage(err), true);
    } finally {
      setLoading(false);
    }
  };

  const loadNearbyDeals = useCallback(async (
    lat = location[0], lng = location[1], selectedRadius = radius
  ) => {
    setLoading(true);
    try {
      const response = await api.get("/deals/nearby", {
        params: { latitude: lat, longitude: lng, radius: selectedRadius }
      });
      setDeals(response.data.deals || []);
    } catch (err) {
      notify(errorMessage(err), true);
    } finally {
      setLoading(false);
    }
  }, [location, radius]);

  const getGPSLocation = () => {
    if (!navigator.geolocation) {
      notify("GPS is not supported by this browser.", true);
      return;
    }
    setLoading(true);
    navigator.geolocation.getCurrentPosition(position => {
      const next: [number, number] = [
        position.coords.latitude, position.coords.longitude
      ];
      setLocation(next);
      loadNearbyDeals(next[0], next[1], radius);
    }, () => {
      setLoading(false);
      notify("Location permission denied. Showing the default map area.", true);
    }, { enableHighAccuracy: true, timeout: 12000 });
  };

  const loadCoupons = useCallback(async () => {
    try {
      const response = await api.get("/coupons/mine");
      setCoupons(response.data.coupons || []);
    } catch (err) { notify(errorMessage(err), true); }
  }, []);

  const loadBusinesses = useCallback(async () => {
    try {
      const response = await api.get("/businesses/mine");
      setBusinesses(response.data.businesses || []);
    } catch (err) { notify(errorMessage(err), true); }
  }, []);

  const loadAdmin = useCallback(async () => {
    try {
      const [dashboard, businessList, dealList] = await Promise.all([
        api.get("/admin/dashboard"),
        api.get("/admin/businesses/pending"),
        api.get("/admin/deals/pending")
      ]);
      setStats(dashboard.data);
      setPendingBusinesses(businessList.data.businesses || []);
      setPendingDeals(dealList.data.deals || []);
    } catch (err) { notify(errorMessage(err), true); }
  }, []);

  useEffect(() => {
    if (!token) return;
    api.get("/auth/me")
      .then(response => {
        setUser(response.data.user);
        localStorage.setItem("dealbridge_user", JSON.stringify(response.data.user));
      })
      .catch(() => logout());
  }, [token]);

  useEffect(() => {
    if (!user) return;
    if (user.role === "CUSTOMER") {
      loadNearbyDeals();
      loadCoupons();
    }
    if (user.role === "BUSINESS_OWNER") loadBusinesses();
    if (user.role === "ADMIN") loadAdmin();
  }, [user, loadNearbyDeals, loadCoupons, loadBusinesses, loadAdmin]);

  const claimCoupon = async (dealId: number) => {
    try {
      const response = await api.post(`/coupons/claim/${dealId}`);
      notify(response.data.message);
      loadCoupons();
    } catch (err) { notify(errorMessage(err), true); }
  };

  const registerBusiness = async (event: React.FormEvent) => {
    event.preventDefault();
    try {
      const response = await api.post("/businesses", {
        ...businessForm,
        categoryId: Number(businessForm.categoryId),
        latitude: location[0], longitude: location[1]
      });
      notify(response.data.message);
      setBusinessForm({
        name: "", categoryId: "1", description: "", phone: "",
        email: "", address: "", city: "", state: "", postalCode: ""
      });
      loadBusinesses();
    } catch (err) { notify(errorMessage(err), true); }
  };

  const createDeal = async (event: React.FormEvent) => {
    event.preventDefault();
    try {
      const response = await api.post("/deals", {
        ...dealForm,
        businessId: Number(dealForm.businessId),
        discountValue: dealForm.discountType === "SPECIAL" ? null : Number(dealForm.discountValue),
        startsAt: dealForm.startsAt.replace("T", " "),
        expiresAt: dealForm.expiresAt.replace("T", " "),
        totalClaimLimit: dealForm.totalClaimLimit ? Number(dealForm.totalClaimLimit) : null
      });
      notify(response.data.message);
      setDealForm({
        businessId: "", title: "", description: "", discountType: "PERCENTAGE",
        discountValue: "10", terms: "", startsAt: "", expiresAt: "", totalClaimLimit: ""
      });
    } catch (err) { notify(errorMessage(err), true); }
  };

  const redeemCoupon = async (event: React.FormEvent) => {
    event.preventDefault();
    try {
      const response = await api.post("/coupons/redeem", { couponCode: redeemCode.trim() });
      notify(response.data.message);
      setRedeemCode("");
    } catch (err) { notify(errorMessage(err), true); }
  };

  const updateBusinessStatus = async (id: number, status: string) => {
    try {
      const response = await api.patch(`/admin/businesses/${id}/status`, { status });
      notify(response.data.message);
      loadAdmin();
    } catch (err) { notify(errorMessage(err), true); }
  };

  const updateDealStatus = async (id: number, status: string) => {
    try {
      const response = await api.patch(`/admin/deals/${id}/status`, { status });
      notify(response.data.message);
      loadAdmin();
    } catch (err) { notify(errorMessage(err), true); }
  };

  const filteredDeals = deals.filter(deal =>
    `${deal.title} ${deal.business_name} ${deal.city || ""}`
      .toLowerCase().includes(searchText.toLowerCase())
  );

  const navItems = user?.role === "CUSTOMER"
    ? [
        { id: "discover" as Tab, label: "Discover", icon: Search },
        { id: "coupons" as Tab, label: "My Coupons", icon: Ticket }
      ]
    : user?.role === "BUSINESS_OWNER"
    ? [
        { id: "business" as Tab, label: "My Businesses", icon: Store },
        { id: "deals" as Tab, label: "Manage Deals", icon: Tag },
        { id: "redeem" as Tab, label: "Redeem Coupon", icon: CheckCircle }
      ]
    : [{ id: "admin" as Tab, label: "Admin Dashboard", icon: ShieldCheck }];

  if (!user || !token) {
    return (
      <div className="auth-layout">
        <section className="auth-visual">
          <div className="auth-brand">
            <div className="brand-icon"><Store size={24} /></div>
            <span>Deal<span>Bridge</span></span>
          </div>

          <div className="auth-hero-content">
            <div className="hero-chip"><Sparkles size={14} /> THE LOCAL ADVANTAGE</div>
            <h1>Your city is full of <span>great deals.</span></h1>
            <p>Discover the best of your neighbourhood. Find local favourites, unlock exclusive offers and make every purchase more rewarding.</p>

            <div className="hero-preview">
              <div className="preview-top">
                <div className="preview-icon"><MapPin size={17} /></div>
                <div><strong>Deals near you</strong><small>Discover something great today</small></div>
                <span className="live-dot">LIVE</span>
              </div>
              <div className="preview-offers">
                <div className="preview-offer"><span className="offer-emoji">☕</span><div><strong>Neighbourhood cafés</strong><small>Fresh offers around the corner</small></div><b>20% OFF</b></div>
                <div className="preview-offer"><span className="offer-emoji">🛍️</span><div><strong>Local shopping</strong><small>Discover independent stores</small></div><b>15% OFF</b></div>
              </div>
            </div>

            <div className="hero-benefits">
              <div><MapPinned size={17} /><span>Discover nearby</span></div>
              <div><Gift size={17} /><span>Unlock rewards</span></div>
              <div><ShieldCheck size={17} /><span>Support local</span></div>
            </div>
          </div>

          <div className="auth-visual-footer">
            <span>© 2026 DealBridge</span>
            <span>Discover local. Support local.</span>
          </div>
          <div className="auth-orb auth-orb-one" />
          <div className="auth-orb auth-orb-two" />
        </section>

        <section className="auth-panel">
          <div className="auth-form-wrap">
            <div className="mobile-brand">
              <div className="brand-icon"><Store size={22} /></div>
              <strong>Deal<span>Bridge</span></strong>
            </div>

            <div className="auth-heading">
              <span className="eyebrow">{authMode === "login" ? "WELCOME BACK" : "JOIN THE COMMUNITY"}</span>
              <h2>{authMode === "login" ? "Good to see you." : "Let's get started."}</h2>
              <p>{authMode === "login" ? "Sign in and pick up where you left off." : "Create your account and discover more."}</p>
            </div>

            <div className="auth-mode-switch">
              <button className={authMode === "login" ? "active" : ""} onClick={() => setAuthMode("login")}>Sign in</button>
              <button className={authMode === "register" ? "active" : ""} onClick={() => setAuthMode("register")}>Create account</button>
            </div>

            <div className="account-choice-label">
              <span>{authMode === "register" ? "I WANT TO JOIN AS A" : "CHOOSE YOUR EXPERIENCE"}</span>
              <span className="choice-required">Select one</span>
            </div>

            <div className="account-choices">
              <button type="button" className={`account-choice ${authRole === "CUSTOMER" ? "chosen" : ""}`} onClick={() => setAuthRole("CUSTOMER")}>
                <div className="choice-icon customer-icon"><ShoppingBag size={21} /></div>
                <div className="choice-copy"><strong>Customer</strong><small>Find offers & save money</small></div>
                <span className="choice-check"><CheckCircle size={17} /></span>
              </button>
              <button type="button" className={`account-choice ${authRole === "BUSINESS_OWNER" ? "chosen" : ""}`} onClick={() => setAuthRole("BUSINESS_OWNER")}>
                <div className="choice-icon business-icon"><Building2 size={21} /></div>
                <div className="choice-copy"><strong>Business owner</strong><small>Promote your local business</small></div>
                <span className="choice-check"><CheckCircle size={17} /></span>
              </button>
            </div>

            <form onSubmit={authenticate} className="auth-form">
              {authMode === "register" && (
                <>
                  <div className="field">
                    <label>Full name</label>
                    <div className="input-with-icon"><User size={17} /><input required value={authName} onChange={e => setAuthName(e.target.value)} placeholder="Your full name" /></div>
                  </div>
                  <div className="field">
                    <label>Phone number <span className="optional-label">Optional</span></label>
                    <div className="input-with-icon"><Phone size={17} /><input value={authPhone} onChange={e => setAuthPhone(e.target.value)} placeholder="Your mobile number" /></div>
                  </div>
                </>
              )}

              <div className="field">
                <label>Email address</label>
                <div className="input-with-icon"><Mail size={17} /><input type="email" required value={authEmail} onChange={e => setAuthEmail(e.target.value)} placeholder="you@example.com" /></div>
              </div>
              <div className="field">
                <label>Password</label>
                <div className="input-with-icon"><LockKeyhole size={17} /><input type={showPassword ? "text" : "password"} required minLength={authMode === "register" ? 8 : 1} value={authPassword} onChange={e => setAuthPassword(e.target.value)} placeholder={authMode === "register" ? "At least 8 characters" : "Enter your password"} /><button type="button" className="password-toggle" onClick={() => setShowPassword(!showPassword)}>{showPassword ? "Hide" : "Show"}</button></div>
              </div>

              <button className="auth-submit" disabled={loading}>
                <span>{loading ? "Please wait..." : authMode === "login" ? "Sign in to DealBridge" : "Create my account"}</span>
                {!loading && <ArrowRight size={18} />}
              </button>
            </form>

            {error && <div className="alert error-alert">{error}</div>}
            {message && <div className="alert success-alert">{message}</div>}

            <div className="auth-security"><ShieldCheck size={15} /><span>Your information is protected and secure.</span></div>
            <p className="auth-terms">By continuing, you agree to our Terms of Service and Privacy Policy.</p>
          </div>
        </section>
      </div>
    );
  }

  return (
    <div className="app-shell">
      <aside className={`sidebar ${mobileMenu ? "sidebar-open" : ""}`}>
        <div className="brand"><div className="brand-icon"><Store size={22} /></div>DealBridge</div>
        <div className="sidebar-label">WORKSPACE</div>
        <nav className="side-nav">
          {navItems.map(item => {
            const Icon = item.icon;
            return <button key={item.id} className={`nav-item ${tab === item.id ? "selected" : ""}`} onClick={() => { setTab(item.id); setMobileMenu(false); }}><Icon size={19} />{item.label}<ChevronRight className="nav-chevron" size={15} /></button>;
          })}
        </nav>
        <div className="sidebar-bottom">
          <div className="profile-mini"><div className="avatar">{user.full_name.charAt(0).toUpperCase()}</div><div className="profile-info"><strong>{user.full_name}</strong><span>{user.role.replace("_", " ")}</span></div></div>
          <button className="nav-item logout-button" onClick={logout}><LogOut size={18} /> Sign out</button>
        </div>
      </aside>

      {mobileMenu && <button className="mobile-overlay" onClick={() => setMobileMenu(false)} aria-label="Close menu" />}

      <main className="main-area">
        <header className="topbar">
          <button className="mobile-menu-button" onClick={() => setMobileMenu(!mobileMenu)}>{mobileMenu ? <X /> : <Menu />}</button>
          <div><div className="topbar-title">{user.role === "CUSTOMER" ? "Discover local deals" : user.role === "BUSINESS_OWNER" ? "Business workspace" : "Admin control centre"}</div><div className="topbar-subtitle">Good to see you, {user.full_name.split(" ")[0]}</div></div>
          <div className="topbar-right"><span className="role-pill">{user.role.replace("_", " ")}</span><div className="avatar">{user.full_name.charAt(0).toUpperCase()}</div></div>
        </header>

        <div className="content-area">
          {message && <div className="alert success-alert"><CheckCircle size={17} />{message}<button onClick={() => setMessage("")}>×</button></div>}
          {error && <div className="alert error-alert">{error}<button onClick={() => setError("")}>×</button></div>}

          {user.role === "CUSTOMER" && tab === "discover" && <>
            <div className="page-heading"><div><span className="eyebrow">LOCAL DISCOVERY</span><h1>Deals around you</h1><p>Explore offers from businesses in your neighbourhood.</p></div><button className="outline-button" onClick={() => loadNearbyDeals()}><RefreshCw size={16} /> Refresh</button></div>
            <div className="location-panel"><div className="location-icon"><MapPin size={22} /></div><div className="location-text"><strong>Your discovery area</strong><span>{location[0].toFixed(4)}, {location[1].toFixed(4)}</span></div><select value={radius} onChange={e => { const value = Number(e.target.value); setRadius(value); loadNearbyDeals(location[0], location[1], value); }}><option value={1}>1 km</option><option value={3}>3 km</option><option value={5}>5 km</option><option value={10}>10 km</option><option value={20}>20 km</option></select><button className="primary-button gps-button" onClick={getGPSLocation}><LocateFixed size={17} /> Use my GPS</button></div>
            <div className="search-row"><div className="search-box"><Search size={19} /><input value={searchText} onChange={e => setSearchText(e.target.value)} placeholder="Search deals, shops or cities..." /></div><span className="results-count">{filteredDeals.length} deals found</span></div>
            <div className="discover-grid"><div className="deal-grid">
              {loading && <div className="empty-state">Loading nearby deals...</div>}
              {!loading && filteredDeals.length === 0 && <div className="empty-state"><Gift size={35} /><h3>No active deals nearby</h3><p>Try increasing your search radius or check again later.</p></div>}
              {filteredDeals.map(deal => <article className="deal-card" key={deal.deal_id}><div className="deal-card-top"><span className="deal-tag">{deal.discount_type === "PERCENTAGE" ? `${deal.discount_value}% OFF` : deal.discount_type === "FIXED" ? `₹${deal.discount_value} OFF` : "SPECIAL OFFER"}</span><span className="distance"><MapPin size={13} />{Number(deal.distance_km).toFixed(1)} km</span></div><div className="deal-art"><Gift size={34} /></div><div className="deal-card-body"><h3>{deal.title}</h3><strong className="business-name">{deal.business_name}</strong><p>{deal.description || "Discover this exclusive local offer."}</p><div className="deal-address"><MapPin size={14} />{deal.address}</div><div className="deal-footer"><span><Clock size={14} /> Until {new Date(deal.expires_at).toLocaleDateString()}</span><button className="primary-button claim-button" onClick={() => claimCoupon(deal.deal_id)}>Claim</button></div></div></article>)}
            </div><div className="map-panel"><div className="map-heading"><strong>Explore on map</strong><span>{filteredDeals.length} locations</span></div><MapContainer center={location} zoom={13} scrollWheelZoom className="deal-map" key={`${location[0]}-${location[1]}`}><TileLayer attribution='&copy; <a href="https://www.openstreetmap.org/copyright">OpenStreetMap</a>' url="https://{s}.tile.openstreetmap.org/{z}/{x}/{y}.png" />{filteredDeals.map(deal => <Marker key={deal.deal_id} position={[Number(deal.latitude), Number(deal.longitude)]}><Popup><strong>{deal.business_name}</strong><br />{deal.title}</Popup></Marker>)}</MapContainer></div></div>
          </>}

          {user.role === "CUSTOMER" && tab === "coupons" && <>
            <div className="page-heading"><div><span className="eyebrow">YOUR REWARDS</span><h1>My coupons</h1><p>All your claimed local offers in one place.</p></div><button className="outline-button" onClick={loadCoupons}><RefreshCw size={16} /> Refresh</button></div>
            <div className="stat-row"><StatCard title="Total coupons" value={coupons.length} icon={<Ticket />} /><StatCard title="Available" value={coupons.filter(c => c.status === "CLAIMED").length} icon={<Gift />} /><StatCard title="Redeemed" value={coupons.filter(c => c.status === "REDEEMED").length} icon={<CheckCircle />} /></div>
            <div className="table-card"><div className="table-title">Coupon history</div>{coupons.length === 0 ? <div className="empty-state">You haven't claimed any coupons yet.</div> : <div className="table-scroll"><table><thead><tr><th>Deal</th><th>Business</th><th>Coupon code</th><th>Status</th></tr></thead><tbody>{coupons.map(c => <tr key={c.id}><td>{c.deal_title}</td><td>{c.business_name}</td><td><code>{c.coupon_code}</code></td><td><Status value={c.status} /></td></tr>)}</tbody></table></div>}</div>
          </>}

          {user.role === "BUSINESS_OWNER" && tab === "business" && <>
            <div className="page-heading"><div><span className="eyebrow">MERCHANT WORKSPACE</span><h1>My businesses</h1><p>Register and manage your local business locations.</p></div><button className="outline-button" onClick={loadBusinesses}><RefreshCw size={16} /> Refresh</button></div>
            <div className="form-card"><div className="section-title"><Store size={20} /> Register a business</div><p className="muted">Your business will be reviewed by DealBridge administration.</p>
              <form onSubmit={registerBusiness} className="form-grid">
                <Field label="Business name" value={businessForm.name} onChange={v => setBusinessForm({ ...businessForm, name: v })} required />
                <div className="field"><label>Category</label><select value={businessForm.categoryId} onChange={e => setBusinessForm({ ...businessForm, categoryId: e.target.value })}>{["Restaurants","Cafes","Clothing","Electronics","Salons","Gyms","Grocery","Beauty & Wellness","Home Services","Other"].map((v,i) => <option key={v} value={i+1}>{v}</option>)}</select></div>
                <Field label="Phone" value={businessForm.phone} onChange={v => setBusinessForm({ ...businessForm, phone: v })} required />
                <Field label="Email" value={businessForm.email} onChange={v => setBusinessForm({ ...businessForm, email: v })} />
                <Field label="Address" value={businessForm.address} onChange={v => setBusinessForm({ ...businessForm, address: v })} required />
                <Field label="City" value={businessForm.city} onChange={v => setBusinessForm({ ...businessForm, city: v })} />
                <Field label="State" value={businessForm.state} onChange={v => setBusinessForm({ ...businessForm, state: v })} />
                <Field label="Postal code" value={businessForm.postalCode} onChange={v => setBusinessForm({ ...businessForm, postalCode: v })} />
                <div className="field field-full"><label>Description</label><textarea value={businessForm.description} onChange={e => setBusinessForm({ ...businessForm, description: e.target.value })} placeholder="Tell customers about your business..." /></div>
                <div className="gps-info field-full"><MapPin size={17} /><span>GPS: {location[0].toFixed(5)}, {location[1].toFixed(5)}</span><button type="button" className="text-button" onClick={getGPSLocation}>Update location</button></div>
                <div className="field-full"><button className="primary-button"><Plus size={17} /> Submit business</button></div>
              </form>
            </div>
            <div className="table-card"><div className="table-title">Registered businesses</div>{businesses.length === 0 ? <div className="empty-state">No businesses registered yet.</div> : <div className="table-scroll"><table><thead><tr><th>Business</th><th>Address</th><th>Status</th></tr></thead><tbody>{businesses.map(b => <tr key={b.id}><td>{b.name}</td><td>{b.address}</td><td><Status value={b.verification_status} /></td></tr>)}</tbody></table></div>}</div>
          </>}

          {user.role === "BUSINESS_OWNER" && tab === "deals" && <>
            <div className="page-heading"><div><span className="eyebrow">OFFER MANAGEMENT</span><h1>Create a deal</h1><p>Publish an offer for customers near your business.</p></div></div>
            <div className="form-card narrow-card"><div className="section-title"><Tag size={20} /> New offer</div><form onSubmit={createDeal} className="form-stack">
              <div className="field"><label>Select approved business</label><select required value={dealForm.businessId} onChange={e => setDealForm({ ...dealForm, businessId: e.target.value })}><option value="">Choose a business</option>{businesses.filter(b => b.verification_status === "APPROVED").map(b => <option key={b.id} value={b.id}>{b.name}</option>)}</select></div>
              <Field label="Offer title" value={dealForm.title} onChange={v => setDealForm({ ...dealForm, title: v })} required />
              <div className="field"><label>Description</label><textarea value={dealForm.description} onChange={e => setDealForm({ ...dealForm, description: e.target.value })} /></div>
              <div className="form-grid"><div className="field"><label>Discount type</label><select value={dealForm.discountType} onChange={e => setDealForm({ ...dealForm, discountType: e.target.value })}><option value="PERCENTAGE">Percentage</option><option value="FIXED">Fixed amount</option><option value="SPECIAL">Special offer</option></select></div>{dealForm.discountType !== "SPECIAL" && <Field label="Discount value" inputType="number" value={dealForm.discountValue} onChange={v => setDealForm({ ...dealForm, discountValue: v })} required />}</div>
              <Field label="Terms and conditions" value={dealForm.terms} onChange={v => setDealForm({ ...dealForm, terms: v })} />
              <div className="form-grid"><Field label="Starts at" inputType="datetime-local" value={dealForm.startsAt} onChange={v => setDealForm({ ...dealForm, startsAt: v })} required /><Field label="Expires at" inputType="datetime-local" value={dealForm.expiresAt} onChange={v => setDealForm({ ...dealForm, expiresAt: v })} required /></div>
              <Field label="Maximum coupon claims (optional)" inputType="number" value={dealForm.totalClaimLimit} onChange={v => setDealForm({ ...dealForm, totalClaimLimit: v })} />
              <button className="primary-button full-button"><Plus size={17} /> Submit deal for approval</button>
            </form></div>
          </>}

          {user.role === "BUSINESS_OWNER" && tab === "redeem" && <>
            <div className="page-heading"><div><span className="eyebrow">COUPON VERIFICATION</span><h1>Redeem a coupon</h1><p>Verify a customer's coupon when they visit your shop.</p></div></div>
            <div className="form-card narrow-card redeem-card"><div className="redeem-icon"><Ticket size={35} /></div><h2>Verify coupon code</h2><p className="muted">Enter the unique code displayed on the customer's phone.</p><form onSubmit={redeemCoupon} className="form-stack"><Field label="Coupon code" value={redeemCode} onChange={setRedeemCode} required placeholder="DB-XXXXXXXXXXXX" /><button className="primary-button full-button"><CheckCircle size={18} /> Verify and redeem</button></form></div>
          </>}

          {user.role === "ADMIN" && tab === "admin" && <>
            <div className="page-heading"><div><span className="eyebrow">PLATFORM MANAGEMENT</span><h1>Admin dashboard</h1><p>Monitor activity and manage business and deal approvals.</p></div><button className="outline-button" onClick={loadAdmin}><RefreshCw size={16} /> Refresh</button></div>
            <div className="stat-row admin-stats"><StatCard title="Total users" value={stats.users ?? 0} icon={<User />} /><StatCard title="Businesses" value={stats.businesses ?? 0} icon={<Store />} /><StatCard title="Pending shops" value={stats.pendingBusinesses ?? 0} icon={<Clock />} /><StatCard title="Total deals" value={stats.deals ?? 0} icon={<Tag />} /><StatCard title="Pending deals" value={stats.pendingDeals ?? 0} icon={<Ticket />} /><StatCard title="Coupons" value={stats.coupons ?? 0} icon={<Gift />} /></div>
            <div className="table-card"><div className="table-title">Pending business approvals ({pendingBusinesses.length})</div>{pendingBusinesses.length === 0 ? <div className="empty-state">No pending business approvals.</div> : <div className="table-scroll"><table><thead><tr><th>Business</th><th>Address</th><th>Owner</th><th>Actions</th></tr></thead><tbody>{pendingBusinesses.map(b => <tr key={b.id}><td>{b.name}</td><td>{b.address}</td><td>{(b as Business & { owner_name?: string }).owner_name}</td><td><div className="action-group"><button className="approve-button" onClick={() => updateBusinessStatus(b.id,"APPROVED")}>Approve</button><button className="reject-button" onClick={() => updateBusinessStatus(b.id,"REJECTED")}>Reject</button></div></td></tr>)}</tbody></table></div>}</div>
            <div className="table-card"><div className="table-title">Pending deal approvals ({pendingDeals.length})</div>{pendingDeals.length === 0 ? <div className="empty-state">No pending deals.</div> : <div className="table-scroll"><table><thead><tr><th>Deal</th><th>Business</th><th>Actions</th></tr></thead><tbody>{pendingDeals.map(deal => { const item = deal as { id: number; title: string; business_name: string }; return <tr key={item.id}><td>{item.title}</td><td>{item.business_name}</td><td><div className="action-group"><button className="approve-button" onClick={() => updateDealStatus(item.id,"ACTIVE")}>Approve</button><button className="reject-button" onClick={() => updateDealStatus(item.id,"REJECTED")}>Reject</button></div></td></tr>; })}</tbody></table></div>}</div>
          </>}

          <footer className="app-footer"><span>© 2026 DealBridge</span><span>Discover local. Support local.</span></footer>
        </div>
      </main>
    </div>
  );
}

function Field({ label, value, onChange, required = false, inputType = "text", placeholder = "" }: {
  label: string; value: string; onChange: (value: string) => void;
  required?: boolean; inputType?: string; placeholder?: string;
}) {
  return <div className="field"><label>{label}</label><input type={inputType} value={value} onChange={e => onChange(e.target.value)} required={required} placeholder={placeholder} /></div>;
}

function StatCard({ title, value, icon }: {
  title: string; value: number; icon: React.ReactNode;
}) {
  return <div className="stat-card"><div className="stat-icon">{icon}</div><div><span>{title}</span><strong>{value}</strong></div></div>;
}

function Status({ value }: { value: string }) {
  return <span className={`status-pill status-${value.toLowerCase()}`}>{value}</span>;
}

export default App;
