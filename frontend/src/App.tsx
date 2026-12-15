import QRCode from "qrcode";
import { Html5QrcodeScanner } from "html5-qrcode";
import type * as React from "react";
import { useCallback, useEffect, useState } from "react";
import axios from "axios";
import { MapContainer, TileLayer, Marker, Popup } from "react-leaflet";
import MarkerClusterGroup from "react-leaflet-cluster";
import "react-leaflet-cluster/dist/assets/MarkerCluster.css";
import "react-leaflet-cluster/dist/assets/MarkerCluster.Default.css";
import ReviewsPanel from "./ReviewsPanel";
import {
  Store, MapPin, Tag, Ticket, ShieldCheck, LogOut, Search,
  RefreshCw, Plus, CheckCircle, Clock, User, Menu, X,
  LocateFixed, Gift, TrendingUp, ArrowRight, Sparkles,
  ShoppingBag, Building2, LockKeyhole, Mail, Phone,
  MapPinned, ChevronRight, CreditCard, Crown, CalendarDays,
  Check, AlertCircle
} from "lucide-react";

type RazorpayResponse = {
  razorpay_order_id: string;
  razorpay_payment_id: string;
  razorpay_signature: string;
};

type RazorpayOptions = {
  key: string;
  amount: number;
  currency: string;
  name: string;
  description: string;
  order_id: string;
  hidden?: { contact?: boolean; email?: boolean };
  config?: {
    display: { hide: { method: string; flows?: string[] }[] };
  };
  prefill?: { name?: string; email?: string; contact?: string };
  notes?: Record<string, string>;
  theme?: { color: string };
  handler: (response: RazorpayResponse) => void;
  modal?: { ondismiss?: () => void };
};

type RazorpayInstance = {
  open: () => void;
  on: (
    event: string,
    callback: (response: { error?: { description?: string } }) => void
  ) => void;
};

declare global {
  interface Window {
    Razorpay?: new (options: RazorpayOptions) => RazorpayInstance;
  }
}

function loadRazorpayScript(): Promise<boolean> {
  return new Promise(resolve => {
    if (window.Razorpay) {
      resolve(true);
      return;
    }

    const existingScript = document.querySelector(
      'script[src="https://checkout.razorpay.com/v1/checkout.js"]'
    );
    if (existingScript) existingScript.remove();

    const script = document.createElement("script");
    script.src = "https://checkout.razorpay.com/v1/checkout.js";
    script.async = true;
    script.onload = () => resolve(Boolean(window.Razorpay));
    script.onerror = () => resolve(false);
    document.body.appendChild(script);
  });
}

const API_URL = import.meta.env.VITE_API_URL || "http://localhost:5000/api";
const api = axios.create({ baseURL: API_URL, timeout: 15000 });

api.interceptors.request.use(config => {
  const token = localStorage.getItem("dealbridge_token");
  if (token) config.headers.Authorization = `Bearer ${token}`;
  return config;
});

type Role = "CUSTOMER" | "BUSINESS_OWNER" | "ADMIN";

type UserData = {
  id: number;
  full_name: string;
  email: string;
  phone?: string | null;
  role: Role;
};

type Deal = {
  id?: number;
  deal_id: number;
  title: string;
  description?: string;
  discount_type: string;
  discount_value?: number;
  business_id: number;
  business_name: string;
  address: string;
  city?: string;
  phone?: string;
  latitude: number;
  longitude: number;
  distance_km: number;
  expires_at: string;
  status?: string;
};

type Business = {
  id: number;
  name: string;
  address: string;
  city?: string;
  verification_status: string;
};
type MapBusiness = {
  id: number;
  name: string;
  description: string | null;
  address: string;
  city: string;
  state: string;
  latitude: number | string;
  longitude: number | string;
  category: string | null;
};

type Coupon = {
  id: number;
  coupon_code: string;
  status: string;
  deal_title: string;
  business_name: string;
  address: string;
};

type Subscription = {
  business_id: number;
  business_name: string;
  verification_status: string;
  subscription_id: number | null;
  plan_code: string;
  plan_name: string;
  monthly_price: string | number;
  max_active_deals: number;
  priority_listing: number;
  advanced_analytics: number;
  subscription_status: string;
  trial_started_at: string | null;
  trial_ends_at: string | null;
  current_period_start: string | null;
  current_period_end: string | null;
  cancel_at_period_end: number;
};

type Plan = {
  id: number;
  plan_code: string;
  plan_name: string;
  monthly_price: string | number;
  max_active_deals: number;
  priority_listing: number;
  advanced_analytics: number;
};

type Tab =
  | "discover" | "coupons" | "business"
  | "deals" | "redeem" | "admin" | "subscriptions";

type AdminView =
  | "dashboard"
  | "users"
  | "businesses"
  | "pendingBusinesses"
  | "deals"
  | "pendingDeals"
  | "coupons";

type AdminRecord = Record<string, unknown>;

type AdminPagination = {
  page: number;
  limit: number;
  total: number;
  totalPages: number;
};

const defaultLocation: [number, number] = [20.9042, 74.7749];

/* ---------- Landing page content ---------- */
const HOW_IT_WORKS = {
  customer: [
    { icon: LocateFixed, title: "Share your area", text: "Use GPS or pick a radius. We show verified shops near you, on a list and a map." },
    { icon: Search, title: "Find a deal you like", text: "Browse cafés, salons, gyms and more. Read real reviews before you go." },
    { icon: Ticket, title: "Claim your coupon", text: "Tap Claim and get a unique code instantly. It lives in My Coupons." },
    { icon: CheckCircle, title: "Show it and save", text: "Show the code at the counter. The shop verifies it and your discount is applied." },
  ],
  business: [
    { icon: Building2, title: "Register your shop", text: "Add your address, category and location. Our team reviews and approves it." },
    { icon: Tag, title: "Publish an offer", text: "Set a percentage, fixed or special deal with your own dates and claim limit." },
    { icon: MapPinned, title: "Get found nearby", text: "Approved deals appear to customers around you. Priority plans rank higher." },
    { icon: CheckCircle, title: "Redeem and grow", text: "Verify coupon codes at the counter and track your plan and deal usage." },
  ],
};

const CUSTOMER_BENEFITS = [
  { title: "Real savings, close to home", text: "Percentage, fixed and special offers from shops within a few kilometres." },
  { title: "Nothing to print or remember", text: "Every coupon is a unique code on your phone. Claim it in one tap." },
  { title: "Trust before you visit", text: "Only admin-approved businesses are listed, with customer reviews on each." },
  { title: "Free for customers", text: "Creating an account and claiming deals costs nothing." },
];

const BUSINESS_BENEFITS = [
  { title: "Reach people already nearby", text: "Your deal shows up for customers searching in your area, right when they can walk in." },
  { title: "Start with a free trial", text: "Try the Growth plan first. Move to Basic, Growth or Premium when you are ready." },
  { title: "Safe, simple redemption", text: "One code per customer, verified at the counter. No paper, no confusion." },
  { title: "Know your limits and results", text: "See deal usage against your plan, and unlock priority listing and analytics as you grow." },
];

const adminColumns: Record<AdminView, string[][]> = {
  users: [["full_name", "Name"], ["email", "Email"], ["role", "Role"], ["created_at", "Registered"]],
  businesses: [["name", "Business"], ["owner_name", "Owner"], ["owner_email", "Email"], ["city", "City"], ["verification_status", "Status"]],
  pendingBusinesses: [["name", "Business"], ["owner_name", "Owner"], ["owner_email", "Email"], ["city", "City"]],
  deals: [["title", "Deal"], ["business_name", "Business"], ["discount_type", "Discount"], ["status", "Status"]],
  pendingDeals: [["title", "Deal"], ["business_name", "Business"], ["discount_type", "Discount"], ["status", "Status"]],
  coupons: [["coupon_code", "Coupon Code"], ["discount_value", "Discount"], ["status", "Status"], ["customer_name", "Customer"], ["deal_title", "Deal"]],
  dashboard: [],
};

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

  // Authentication state
  const [authStep, setAuthStep] = useState<"role" | "auth">("role");
  const [authMode, setAuthMode] = useState<"login" | "register">("login");
  const [authRole, setAuthRole] = useState<Role>("CUSTOMER");
  const [adminLoginMode, setAdminLoginMode] = useState(false);
  const [flowTab, setFlowTab] = useState<"customer" | "business">("customer");

  const [authName, setAuthName] = useState("");
  const [authEmail, setAuthEmail] = useState("");
  const [authPhone, setAuthPhone] = useState("");
  const [authPassword, setAuthPassword] = useState("");
  const [showPassword, setShowPassword] = useState(false);

  // Business email OTP verification state
  const [pendingVerification, setPendingVerification] = useState(false);
  const [verificationUserId, setVerificationUserId] = useState<number | null>(null);
  const [verificationEmail, setVerificationEmail] = useState("");
  const [verificationOtp, setVerificationOtp] = useState("");
  const [otpLoading, setOtpLoading] = useState(false);
  // Password reset state
const [authView, setAuthView] = useState<
  "normal" | "forgot-password" | "reset-password"
>("normal");

const [forgotEmail, setForgotEmail] = useState("");
const [forgotLoading, setForgotLoading] = useState(false);

const [resetToken, setResetToken] = useState("");
const [newPassword, setNewPassword] = useState("");
const [confirmNewPassword, setConfirmNewPassword] = useState("");
const [resetLoading, setResetLoading] = useState(false);

const [showNewPassword, setShowNewPassword] = useState(false);
const [showConfirmPassword, setShowConfirmPassword] = useState(false);

useEffect(() => {
  const params = new URLSearchParams(window.location.search);
  const token = params.get("resetToken");

  if (token) {
    setResetToken(token);
    setAuthStep("auth");
    setAuthMode("login");
    setAuthView("reset-password");

    // Remove the token from the browser address bar
    window.history.replaceState(
      {},
      document.title,
      window.location.pathname
    );
  }
}, []);

  const [deals, setDeals] = useState<Deal[]>([]);
  const [coupons, setCoupons] = useState<Coupon[]>([]);
  const [businesses, setBusinesses] = useState<Business[]>([]);
  const [mapBusinesses, setMapBusinesses] = useState<MapBusiness[]>([]);
  const [mapLoading, setMapLoading] = useState(false);
  const [pendingBusinesses, setPendingBusinesses] = useState<Business[]>([]);
  const [pendingDeals, setPendingDeals] = useState<Record<string, unknown>[]>([]);
  const [stats, setStats] = useState<Record<string, number>>({});

  const [adminView, setAdminView] = useState<AdminView>("dashboard");
  const [adminRecords, setAdminRecords] = useState<AdminRecord[]>([]);
  const [adminSearch, setAdminSearch] = useState("");
  const [adminPage, setAdminPage] = useState(1);
  const [adminPagination, setAdminPagination] = useState<AdminPagination>({
    page: 1, limit: 10, total: 0, totalPages: 1,
  });
  const [adminListLoading, setAdminListLoading] = useState(false);

  const [location, setLocation] = useState<[number, number]>(defaultLocation);
  const [radius, setRadius] = useState(5);
  const [searchText, setSearchText] = useState("");

  // Reviews panel state
  const [reviewsBusinessId, setReviewsBusinessId] = useState<number | null>(null);

  // Subscription dashboard state
  const [subscriptions, setSubscriptions] = useState<Subscription[]>([]);
  const [plans, setPlans] = useState<Plan[]>([]);
  const [subscriptionDeals, setSubscriptionDeals] = useState<Deal[]>([]);
  const [subscriptionLoading, setSubscriptionLoading] = useState(false);
  const [changingPlan, setChangingPlan] = useState<number | null>(null);
  const [selectedBusinessId, setSelectedBusinessId] = useState<number | "">("");
  const [payingPlan, setPayingPlan] = useState<string | null>(null);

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
    setTab(
      newUser.role === "CUSTOMER" ? "discover" :
      newUser.role === "BUSINESS_OWNER" ? "business" : "admin"
    );
  };

  const logout = () => {
    localStorage.removeItem("dealbridge_token");
    localStorage.removeItem("dealbridge_user");
    setToken("");
    setUser(null);
    setDeals([]);
    setCoupons([]);
    setBusinesses([]);
    setSubscriptions([]);
    setPlans([]);
    setSubscriptionDeals([]);
    setSelectedBusinessId("");
    setReviewsBusinessId(null);
    setTab("discover");
  };

  // Registration and login
  const authenticate = async (event: React.FormEvent) => {
    event.preventDefault();
    setLoading(true);
    notify("");

    try {
      const response = authMode === "register"
        ? await api.post("/auth/register", {
            fullName: authName.trim(),
            email: authEmail.trim(),
            phone: authPhone.trim() || undefined,
            password: authPassword,
            role: authRole
          })
        : await api.post("/auth/login", {
            email: authEmail.trim(),
            password: authPassword,
            role: authRole
          });

      const data = response.data;

      // Preserve business-owner email OTP verification.
      if (data.requiresEmailVerification) {
        setVerificationUserId(Number(data.userId));
        setVerificationEmail(data.email || authEmail.trim());
        setVerificationOtp("");
        setPendingVerification(true);

        notify(
          data.otpSent === false
            ? data.message || "Your account was created, but the verification email could not be sent. Please try resending the code."
            : data.message || "Verification code sent to your email."
        );
        return;
      }

      // Successful registration: return to login without creating a session.
      if (authMode === "register") {
        setAuthMode("login");
        setAuthEmail(authEmail.trim());
        setAuthPassword("");
        setAuthName("");
        setAuthPhone("");

        notify(
          "Registration Successful! Your account has been created. Please log in using your registered email and password."
        );
        return;
      }

      // Login must return a valid session.
      if (!data.token || !data.user) {
        throw new Error(data.message || "The server returned an incomplete login response.");
      }

      const account = data.user;

      saveSession(data.token, {
        id: account.id,
        full_name: account.full_name,
        email: account.email,
        phone: account.phone,
        role: account.role
      });

      notify(data.message || "Login successful.");
    } catch (err) {
      // Redirect unverified business owners to OTP verification.
      if (
        axios.isAxiosError(err) &&
        err.response?.status === 403 &&
        err.response?.data?.requiresEmailVerification
      ) {
        const data = err.response.data;

        setVerificationUserId(Number(data.userId));
        setVerificationEmail(data.email || authEmail.trim());
        setVerificationOtp("");
        setPendingVerification(true);

        notify(data.message || "Please verify your email before logging in.");
      } else {
        notify(errorMessage(err), true);
      }
    } finally {
      setLoading(false);
    }
  };
  
  const requestPasswordReset = async (
    e: React.FormEvent<HTMLFormElement>
  ) => {
    e.preventDefault();

    const email = forgotEmail.trim().toLowerCase();

    if (!email) {
      notify("Please enter your registered email address.");
      return;
    }

    try {
      setForgotLoading(true);
      notify("");

      const response = await api.post("/auth/forgot-password", {
        email,
        role: authRole,
      });

      notify(
        response.data?.message ||
          "If an eligible account exists with that email address, a password reset link will be sent shortly."
      );
    } catch (err: any) {
      notify(
        err.response?.data?.message ||
          "Unable to process your request. Please try again."
      );
    } finally {
      setForgotLoading(false);
    }
  };

  const submitNewPassword = async (
    e: React.FormEvent<HTMLFormElement>
  ) => {
    e.preventDefault();

    if (newPassword.length < 8) {
      notify("Password must contain at least 8 characters.");
      return;
    }

    if (newPassword !== confirmNewPassword) {
      notify("Passwords do not match.");
      return;
    }

    if (!resetToken) {
      notify("Reset link is invalid. Please request a new link.");
      return;
    }

    try {
      setResetLoading(true);
      notify("");

      const response = await api.post("/auth/reset-password", {
        token: resetToken,
        password: newPassword,
      });

      notify(
        response.data?.message ||
          "Password reset successful. You can now sign in."
      );

      setNewPassword("");
      setConfirmNewPassword("");
      setResetToken("");
      setAuthView("normal");
      setAuthMode("login");
      setAuthStep("auth");
    } catch (err: any) {
      notify(
        err.response?.data?.message ||
          "This reset link is invalid or expired. Please request a new one."
      );
    } finally {
      setResetLoading(false);
    }
  };


  // Verify business email OTP
  const verifyBusinessEmail = async (event: React.FormEvent) => {
    event.preventDefault();

    if (!verificationUserId) {
      notify("Verification session not found. Please register or sign in again.", true);
      return;
    }

    if (!/^\d{6}$/.test(verificationOtp.trim())) {
      notify("Please enter a valid 6-digit verification code.", true);
      return;
    }

    setOtpLoading(true);
    notify("");

    try {
      const response = await api.post("/auth/verify-business-email-otp", {
        userId: verificationUserId,
        otp: verificationOtp.trim()
      });

      const data = response.data;

      if (!data.token || !data.user) {
        throw new Error(data.message || "Verification response was incomplete.");
      }

      const account = data.user;

      setPendingVerification(false);
      setVerificationUserId(null);
      setVerificationEmail("");
      setVerificationOtp("");

      saveSession(data.token, {
        id: account.id,
        full_name: account.full_name,
        email: account.email,
        phone: account.phone,
        role: account.role
      });

      notify(data.message || "Email verified successfully. Welcome to DealBridge!");
    } catch (err) {
      notify(errorMessage(err), true);
    } finally {
      setOtpLoading(false);
    }
  };

  // Resend business email OTP
  const resendBusinessEmailOtp = async () => {
    if (!verificationUserId) {
      notify("Verification session not found. Please register or sign in again.", true);
      return;
    }

    setOtpLoading(true);
    notify("");

    try {
      const response = await api.post("/auth/resend-business-email-otp", {
        userId: verificationUserId
      });

      setVerificationOtp("");
      notify(response.data.message || "A new verification code has been sent.");
    } catch (err) {
      notify(errorMessage(err), true);
    } finally {
      setOtpLoading(false);
    }
  };

  const cancelEmailVerification = () => {
    setPendingVerification(false);
    setVerificationUserId(null);
    setVerificationEmail("");
    setVerificationOtp("");
    setAuthMode("login");
    notify("");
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
        position.coords.latitude,
        position.coords.longitude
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
    } catch (err) {
      notify(errorMessage(err), true);
    }
  }, []);

  const loadBusinesses = useCallback(async () => {
    try {
      const response = await api.get("/businesses/mine");
      setBusinesses(response.data.businesses || []);
    } catch (err) {
      notify(errorMessage(err), true);
    }
  }, []);
  const loadMapBusinesses = useCallback(async () => {
  setMapLoading(true);

  try {
    const response = await api.get("/businesses/map");
    setMapBusinesses(response.data.businesses || []);
  } catch (err) {
    notify(errorMessage(err), true);
  } finally {
    setMapLoading(false);
  }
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
    } catch (err) {
      notify(errorMessage(err), true);
    }
  }, []);

  const loadAdminList = useCallback(async (
    view: AdminView,
    page = 1,
    search = ""
  ) => {
    const endpointMap: Record<Exclude<AdminView, "dashboard">, string> = {
      users: "/admin/users",
      businesses: "/admin/businesses",
      pendingBusinesses: "/admin/businesses/pending",
      deals: "/admin/deals",
      pendingDeals: "/admin/deals/pending",
      coupons: "/admin/coupons",
    };

    if (view === "dashboard") return;

    try {
      setAdminListLoading(true);

      const response = await api.get(endpointMap[view], {
        params: { page, limit: 10, search },
      });

      const listKey = {
        users: "users",
        businesses: "businesses",
        pendingBusinesses: "businesses",
        deals: "deals",
        pendingDeals: "deals",
        coupons: "coupons",
      }[view];

      const records = response.data[listKey] || [];
      const pagination = response.data.pagination;

      setAdminRecords(records);

      if (pagination) {
        setAdminPagination(pagination);
      } else {
        const filteredRecords = records.filter((record: AdminRecord) =>
          Object.values(record).some((value) =>
            String(value ?? "").toLowerCase().includes(search.toLowerCase())
          )
        );

        const totalPages = Math.max(1, Math.ceil(filteredRecords.length / 10));
        const safePage = Math.min(page, totalPages);

        setAdminRecords(filteredRecords.slice((safePage - 1) * 10, safePage * 10));
        setAdminPagination({
          page: safePage,
          limit: 10,
          total: filteredRecords.length,
          totalPages,
        });
      }

      setAdminPage(page);
    } catch (err) {
      notify(errorMessage(err), true);
    } finally {
      setAdminListLoading(false);
    }
  }, []);

  const openAdminList = (view: AdminView) => {
    setAdminView(view);
    setAdminSearch("");
    setAdminPage(1);
    setAdminRecords([]);
    loadAdminList(view, 1, "");
  };

  const searchAdminList = (value: string) => {
    setAdminSearch(value);
    setAdminPage(1);
    loadAdminList(adminView, 1, value);
  };

  const changeAdminPage = (page: number) => {
    loadAdminList(adminView, page, adminSearch);
  };

  const returnToAdminDashboard = () => {
    setAdminView("dashboard");
    setAdminSearch("");
    setAdminPage(1);
    setAdminRecords([]);
    loadAdmin();
  };

  const loadSubscriptions = useCallback(async () => {
    setSubscriptionLoading(true);

    try {
      const [planResponse, subscriptionResponse, dealResponse] =
        await Promise.all([
          api.get("/subscriptions/plans"),
          api.get("/subscriptions/mine"),
          api.get("/deals/mine")
        ]);

      const planList = planResponse.data.plans || [];
      const subscriptionList = subscriptionResponse.data.subscriptions || [];

      setPlans(planList);
      setSubscriptions(subscriptionList);
      setSubscriptionDeals(dealResponse.data.deals || []);

      setSelectedBusinessId(previous => {
        const stillExists = subscriptionList.some(
          (sub: Subscription) => Number(sub.business_id) === Number(previous)
        );

        if (stillExists) return previous;

        return subscriptionList.length > 0
          ? Number(subscriptionList[0].business_id)
          : "";
      });
    } catch (err) {
      notify(errorMessage(err), true);
    } finally {
      setSubscriptionLoading(false);
    }
  }, []);

  const selectBasicPlan = async (businessId: number) => {
    const confirmed = window.confirm(
      "Are you sure you want to move this business to the Basic plan?"
    );

    if (!confirmed) return;

    setChangingPlan(businessId);

    try {
      const response = await api.post(
        `/subscriptions/${businessId}/select-plan`,
        { planCode: "BASIC" }
      );

      notify(response.data.message);
      await loadSubscriptions();
    } catch (err) {
      notify(errorMessage(err), true);
    } finally {
      setChangingPlan(null);
    }
  };

  const startManualPayment = async (
    businessId: number,
    planCode: string,
    planName: string
  ) => {
    if (payingPlan) return;

    setPayingPlan(planCode);
    notify("");

    try {
      const scriptLoaded = await loadRazorpayScript();

      if (!scriptLoaded || !window.Razorpay) {
        throw new Error(
          "Unable to load Razorpay Checkout. Please check your internet connection and try again."
        );
      }

      const orderResponse = await api.post(
        "/payments/manual/create-order",
        { businessId, planCode }
      );

      const order = orderResponse.data;

      if (!order.keyId || !order.orderId || !order.amount) {
        throw new Error("Invalid payment order received from the server.");
      }

      const isLiveMode = String(order.keyId).startsWith("rzp_live_");

      const checkout = new window.Razorpay({
        key: order.keyId,
        amount: Number(order.amount),
        currency: order.currency || "INR",
        name: "DealBridge",
        description: `${planName} subscription - ${order.businessName}`,
        order_id: order.orderId,

        hidden: { contact: true, email: true },

        config: isLiveMode
          ? { display: { hide: [{ method: "upi", flows: ["collect"] }] } }
          : undefined,

        prefill: { name: user?.full_name || "" },

        notes: { businessId: String(businessId), planCode },

        theme: { color: "#087451" },

        handler: async (paymentResponse: RazorpayResponse) => {
          try {
            notify("Payment received. Verifying securely...");

            const verifyResponse = await api.post(
              "/payments/manual/verify",
              {
                razorpay_order_id: paymentResponse.razorpay_order_id,
                razorpay_payment_id: paymentResponse.razorpay_payment_id,
                razorpay_signature: paymentResponse.razorpay_signature
              }
            );

            notify(
              verifyResponse.data.message ||
              "Payment verified and subscription activated successfully."
            );

            await loadSubscriptions();
          } catch (verificationError) {
            notify(
              `Payment verification could not be completed: ${errorMessage(verificationError)}. Please contact DealBridge support before attempting another payment.`,
              true
            );
          } finally {
            setPayingPlan(null);
          }
        },

        modal: {
          ondismiss: () => {
            setPayingPlan(null);
            notify("Payment window closed. Your subscription has not been changed.");
          }
        }
      });

      checkout.on("payment.failed", response => {
        setPayingPlan(null);
        notify(response.error?.description || "Payment failed. Please try again.", true);
      });

      checkout.open();
    } catch (err) {
      setPayingPlan(null);
      notify(errorMessage(err), true);
    }
  };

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
  loadMapBusinesses();
}

    if (user.role === "BUSINESS_OWNER") {
      loadBusinesses();
    }

    if (user.role === "ADMIN") {
      loadAdmin();
    }
  }, [
  user,
  loadNearbyDeals,
  loadCoupons,
  loadMapBusinesses,
  loadBusinesses,
  loadAdmin
]);

  useEffect(() => {
    if (user?.role === "BUSINESS_OWNER" && tab === "subscriptions") {
      loadSubscriptions();
    }
  }, [user, tab, loadSubscriptions]);

  const claimCoupon = async (dealId: number) => {
    try {
      const response = await api.post(`/coupons/claim/${dealId}`);
      notify(response.data.message);
      loadCoupons();
    } catch (err) {
      notify(errorMessage(err), true);
    }
  };

  const registerBusiness = async (event: React.FormEvent) => {
    event.preventDefault();

    try {
      const response = await api.post("/businesses", {
        ...businessForm,
        categoryId: Number(businessForm.categoryId),
        latitude: location[0],
        longitude: location[1]
      });

      notify(response.data.message);

      setBusinessForm({
        name: "", categoryId: "1", description: "", phone: "",
        email: "", address: "", city: "", state: "", postalCode: ""
      });

      loadBusinesses();
    } catch (err) {
      notify(errorMessage(err), true);
    }
  };

  const createDeal = async (event: React.FormEvent) => {
    event.preventDefault();

    try {
      const response = await api.post("/deals", {
        ...dealForm,
        businessId: Number(dealForm.businessId),
        discountValue: dealForm.discountType === "SPECIAL"
          ? null : Number(dealForm.discountValue),
        startsAt: dealForm.startsAt.replace("T", " "),
        expiresAt: dealForm.expiresAt.replace("T", " "),
        totalClaimLimit: dealForm.totalClaimLimit
          ? Number(dealForm.totalClaimLimit) : null
      });

      notify(response.data.message);

      setDealForm({
        businessId: "", title: "", description: "",
        discountType: "PERCENTAGE", discountValue: "10",
        terms: "", startsAt: "", expiresAt: "",
        totalClaimLimit: ""
      });

      loadSubscriptions();
    } catch (err) {
      notify(errorMessage(err), true);
    }
  };

  const redeemCoupon = async (event: React.FormEvent) => {
    event.preventDefault();

    try {
      const response = await api.post("/coupons/redeem", {
        couponCode: redeemCode.trim()
      });

      notify(response.data.message);
      setRedeemCode("");
    } catch (err) {
      notify(errorMessage(err), true);
    }
  };

  const updateBusinessStatus = async (id: number, status: string) => {
    try {
      const response = await api.patch(`/admin/businesses/${id}/status`, { status });
      notify(response.data.message);
      loadAdmin();
    } catch (err) {
      notify(errorMessage(err), true);
    }
  };

  const updateDealStatus = async (id: number, status: string) => {
    try {
      const response = await api.patch(`/admin/deals/${id}/status`, { status });
      notify(response.data.message);
      loadAdmin();
    } catch (err) {
      notify(errorMessage(err), true);
    }
  };

  const filteredDeals = deals.filter(deal =>
    `${deal.title} ${deal.business_name} ${deal.city || ""}`
      .toLowerCase().includes(searchText.toLowerCase())
  );

  const selectedSubscription = subscriptions.find(
    sub => Number(sub.business_id) === Number(selectedBusinessId)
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
        { id: "subscriptions" as Tab, label: "Subscriptions", icon: CreditCard },
        { id: "redeem" as Tab, label: "Redeem Coupon", icon: CheckCircle }
      ]
    : [
        { id: "admin" as Tab, label: "Admin Dashboard", icon: ShieldCheck }
      ];

  if (!user || !token) {
    const steps = HOW_IT_WORKS[flowTab];

    return (
      <div className="landing">
        <header className="lp-nav">
          <div className="lp-wrap">
            <a className="lp-logo" href="#top"><i><Store size={20} /></i>Deal<b>Bridge</b></a>
            <nav className="lp-links">
              <a href="#how">How it works</a>
              <a href="#benefits">Benefits</a>
              <a href="#auth">Sign in</a>
            </nav>
            <a className="lp-nav-cta" href="#auth">Get started</a>
          </div>
        </header>

        <section className="lp-hero" id="top">
          <div className="lp-wrap">
            <div>
              <span className="lp-pill"><Sparkles size={15} /> Local deals, verified by us</span>
              <h1>Save at the shops <em>around the corner.</em></h1>
              <p className="lp-lead">
                DealBridge connects neighbourhood businesses with people nearby.
                Customers claim coupons in one tap. Businesses fill their counters.
              </p>

              <div className="lp-hero-actions">
                <a className="lp-btn lp-btn-solid" href="#auth"
                   onClick={() => { setAuthRole("CUSTOMER"); setAdminLoginMode(false); setAuthMode("register"); setAuthStep("auth"); }}>
                  <ShoppingBag size={18} /> I want deals
                </a>
                <a className="lp-btn lp-btn-ghost" href="#auth"
                   onClick={() => { setAuthRole("BUSINESS_OWNER"); setAdminLoginMode(false); setAuthMode("register"); setAuthStep("auth"); }}>
                  <Building2 size={18} /> I own a business
                </a>
              </div>

              <div className="lp-trust">
                <span><ShieldCheck size={16} /> Approved businesses only</span>
                <span><MapPin size={16} /> Works with your GPS</span>
                <span><Gift size={16} /> Free for customers</span>
              </div>

              <div className="lp-ticket" aria-hidden="true">
                <div className="lp-ticket-head"><MapPin size={16} /> 0.8 km away <span className="lp-live">LIVE</span></div>
                <div className="lp-ticket-body">
                  <div className="lp-ticket-emoji">☕</div>
                  <div><strong>Weekend filter coffee</strong><small>Neighbourhood café</small></div>
                  <div className="lp-ticket-off">20% OFF</div>
                </div>
                <div className="lp-ticket-code"><span>Your coupon code</span><code>DB-7K2M9QX4</code></div>
              </div>
            </div>

            <aside className="lp-card" id="auth">
              {!pendingVerification ? (
  authView === "reset-password" ? (
    <>
      <div className="auth-heading">
        <h2>Create a new password</h2>
        <p>Choose a strong password for your DealBridge account.</p>
      </div>

      <form onSubmit={submitNewPassword} className="auth-form" style={{ marginTop: 22 }}>
        <div className="field">
          <label>New password</label>
          <div className="input-with-icon">
            <LockKeyhole size={17} />
            <input
              type={showNewPassword ? "text" : "password"}
              required
              minLength={8}
              maxLength={128}
              autoComplete="new-password"
              value={newPassword}
              onChange={e => setNewPassword(e.target.value)}
              placeholder="Enter new password"
            />
            <button
              type="button"
              className="password-toggle"
              onClick={() => setShowNewPassword(!showNewPassword)}
            >
              {showNewPassword ? "Hide" : "Show"}
            </button>
          </div>
        </div>

        <div className="field">
          <label>Confirm new password</label>
          <div className="input-with-icon">
            <LockKeyhole size={17} />
            <input
              type={showConfirmPassword ? "text" : "password"}
              required
              minLength={8}
              maxLength={128}
              autoComplete="new-password"
              value={confirmNewPassword}
              onChange={e => setConfirmNewPassword(e.target.value)}
              placeholder="Confirm new password"
            />
            <button
              type="button"
              className="password-toggle"
              onClick={() => setShowConfirmPassword(!showConfirmPassword)}
            >
              {showConfirmPassword ? "Hide" : "Show"}
            </button>
          </div>
        </div>

        <button
          type="submit"
          className="auth-submit"
          disabled={resetLoading || newPassword.length < 8 || newPassword !== confirmNewPassword}
        >
          <span>{resetLoading ? "Updating password..." : "Reset password"}</span>
          {!resetLoading && <ShieldCheck size={18} />}
        </button>
      </form>

      <button
        type="button"
        className="back-under"
        onClick={() => {
          setAuthView("normal");
          setAuthMode("login");
          setAuthStep("auth");
          notify("");
        }}
      >
        ← Back to sign in
      </button>
    </>
  ) : authView === "forgot-password" ? (
    <>
      <div className="auth-heading">
        <h2>Forgot your password?</h2>
        <p>Enter your registered email to receive a secure reset link.</p>
      </div>

      <form onSubmit={requestPasswordReset} className="auth-form" style={{ marginTop: 22 }}>
        <div className="field">
          <label>Email address</label>
          <div className="input-with-icon">
            <Mail size={17} />
            <input
              type="email"
              required
              autoComplete="email"
              value={forgotEmail}
              onChange={e => setForgotEmail(e.target.value)}
              placeholder="you@example.com"
            />
          </div>
        </div>

        <button
          type="submit"
          className="auth-submit"
          disabled={forgotLoading || !forgotEmail.trim()}
        >
          <span>{forgotLoading ? "Sending reset link..." : "Send reset link"}</span>
          {!forgotLoading && <Mail size={18} />}
        </button>
      </form>

      <button
        type="button"
        className="back-under"
        disabled={forgotLoading}
        onClick={() => {
          setAuthView("normal");
          setAuthMode("login");
          notify("");
        }}
      >
        ← Back to sign in
      </button>
    </>
  ) : authStep === "role" ? (
                  <>
                    <div className="auth-heading">
                      <h2>Welcome to DealBridge</h2>
                      <p>Choose how you want to continue.</p>
                    </div>

                    <div className="account-choices" style={{ marginTop: 20 }}>
                      <button type="button" className="account-choice"
                        onClick={() => { setAuthRole("CUSTOMER"); setAdminLoginMode(false); setAuthMode("login"); setAuthStep("auth"); notify(""); }}>
                        <div className="choice-icon customer-icon"><ShoppingBag size={22} /></div>
                        <div className="choice-copy"><strong>Customer</strong><small>Find offers near you and save money.</small></div>
                        <ChevronRight size={19} />
                      </button>

                      <button type="button" className="account-choice"
                        onClick={() => { setAuthRole("BUSINESS_OWNER"); setAdminLoginMode(false); setAuthMode("login"); setAuthStep("auth"); notify(""); }}>
                        <div className="choice-icon business-icon"><Building2 size={22} /></div>
                        <div className="choice-copy"><strong>Business</strong><small>Promote your shop and reach customers.</small></div>
                        <ChevronRight size={19} />
                      </button>

                      <button type="button" className="account-choice"
                        onClick={() => { setAuthRole("ADMIN"); setAdminLoginMode(true); setAuthMode("login"); setAuthStep("auth"); notify(""); }}>
                        <div className="choice-icon business-icon"><LockKeyhole size={22} /></div>
                        <div className="choice-copy"><strong>Administrator</strong><small>Restricted platform access.</small></div>
                        <ChevronRight size={19} />
                      </button>
                    </div>
                  </>
                ) : (
                  <>
                    <div className="auth-heading">
                      <h2>
                        {adminLoginMode ? "Administrator sign in"
                          : authMode === "register" ? "Create your account" : "Welcome back"}
                      </h2>
                      <p>
                        {adminLoginMode ? "Sign in to the restricted administration portal."
                          : authRole === "CUSTOMER" ? "Discover local businesses and exclusive offers."
                          : "Manage your business and publish local deals."}
                      </p>
                    </div>

                    {!adminLoginMode && (
                      <div className="auth-mode-switch">
                        <button type="button" className={authMode === "login" ? "active" : ""}
                          onClick={() => { setAuthMode("login"); setAuthPassword(""); notify(""); }}>Sign in</button>
                        <button type="button" className={authMode === "register" ? "active" : ""}
                          onClick={() => { setAuthMode("register"); setAuthPassword(""); notify(""); }}>Register</button>
                      </div>
                    )}

                    <form onSubmit={authenticate} className="auth-form" style={adminLoginMode ? { marginTop: 22 } : undefined}>
                      {authMode === "register" && !adminLoginMode && (
                        <>
                          <div className="field">
                            <label>Full name</label>
                            <div className="input-with-icon"><User size={17} />
                              <input required value={authName} onChange={e => setAuthName(e.target.value)} placeholder="Your full name" autoComplete="name" />
                            </div>
                          </div>
                          <div className="field">
                            <label>Phone number <span className="optional-label">Optional</span></label>
                            <div className="input-with-icon"><Phone size={17} />
                              <input type="tel" inputMode="tel" value={authPhone} onChange={e => setAuthPhone(e.target.value)} placeholder="Your mobile number" autoComplete="tel" />
                            </div>
                          </div>
                        </>
                      )}

                      <div className="field">
                        <label>Email address</label>
                        <div className="input-with-icon"><Mail size={17} />
                          <input type="email" required value={authEmail} onChange={e => setAuthEmail(e.target.value)} placeholder="you@example.com" autoComplete="email" />
                        </div>
                      </div>

                      <div className="field">
                        <label>Password</label>
                        <div className="input-with-icon"><LockKeyhole size={17} />
                          <input
                            type={showPassword ? "text" : "password"}
                            required
                            minLength={authMode === "register" ? 8 : 1}
                            value={authPassword}
                            onChange={e => setAuthPassword(e.target.value)}
                            autoComplete={authMode === "register" ? "new-password" : "current-password"}
                            placeholder={authMode === "register" ? "At least 8 characters" : "Enter your password"}
                          />
                          <button type="button" className="password-toggle" onClick={() => setShowPassword(!showPassword)}>
                            {showPassword ? "Hide" : "Show"}
                          </button>
                        </div>
                        {authMode === "login" && !adminLoginMode && (
  <div className="forgot-password-row">
    <button
      type="button"
      className="forgot-password-link"
      onClick={() => {
        setForgotEmail(authEmail);
        setAuthView("forgot-password");
        notify("");
      }}
    >
      Forgot Password?
    </button>
  </div>
)}
                      </div>

                      <button type="submit" className="auth-submit" disabled={loading}>
                        <span>
                          {loading ? "Please wait..."
                            : adminLoginMode ? "Sign in as administrator"
                            : authMode === "register" ? "Create my account" : "Sign in to DealBridge"}
                        </span>
                        {!loading && <ArrowRight size={18} />}
                      </button>
                    </form>

                    <button
                      type="button"
                      className="back-under"
                      onClick={() => {
                        setAuthStep("role");
                        setAuthMode("login");
                        setAdminLoginMode(false);
                        setAuthPassword("");
                        notify("");
                      }}
                    >
                      ← Back to account selection
                    </button>

                    {adminLoginMode && (
                      <p className="auth-terms">Administrator accounts cannot be created through public registration.</p>
                    )}
                  </>
                )
              ) : (
                <>
                  <div className="auth-heading">
                    <h2>Verify your email</h2>
                    <p>We sent a 6-digit code to <strong>{verificationEmail}</strong></p>
                  </div>

                  <form onSubmit={verifyBusinessEmail} className="auth-form" style={{ marginTop: 22 }}>
                    <div className="field">
                      <label>6-digit verification code</label>
                      <div className="input-with-icon"><LockKeyhole size={17} />
                        <input
                          type="text" inputMode="numeric" autoComplete="one-time-code" maxLength={6} required
                          value={verificationOtp}
                          onChange={e => setVerificationOtp(e.target.value.replace(/\D/g, "").slice(0, 6))}
                          placeholder="Enter OTP"
                        />
                      </div>
                    </div>
                    <button className="auth-submit" type="submit" disabled={otpLoading || verificationOtp.length !== 6}>
                      <span>{otpLoading ? "Verifying..." : "Verify email address"}</span>
                      {!otpLoading && <ShieldCheck size={18} />}
                    </button>
                  </form>

                  <button type="button" className="back-under" disabled={otpLoading} onClick={resendBusinessEmailOtp}>
                    <RefreshCw size={16} /> {otpLoading ? "Please wait..." : "Resend verification code"}
                  </button>
                  <button type="button" className="back-under" disabled={otpLoading} onClick={cancelEmailVerification}>
                    ← Back to sign in
                  </button>
                  <p className="auth-terms">The code expires after 10 minutes. Never share it with anyone.</p>
                </>
              )}

              {error && <div className="alert error-alert">{error}</div>}
              {message && <div className="alert success-alert">{message}</div>}

              <div className="auth-security"><ShieldCheck size={15} /><span>Your information is protected and secure.</span></div>
              <p className="auth-terms">By continuing, you agree to our Terms of Service and Privacy Policy.</p>
            </aside>
          </div>
        </section>

        <section className="lp-section" id="how">
          <div className="lp-wrap">
            <div className="lp-head">
              <h2>How DealBridge works</h2>
              <p>Four simple steps, whether you are shopping or selling.</p>
            </div>

            <div className="lp-tabs" role="tablist">
              <button role="tab" aria-selected={flowTab === "customer"} className={flowTab === "customer" ? "on" : ""} onClick={() => setFlowTab("customer")}>For customers</button>
              <button role="tab" aria-selected={flowTab === "business"} className={flowTab === "business" ? "on" : ""} onClick={() => setFlowTab("business")}>For businesses</button>
            </div>

            <div className="lp-steps">
              {steps.map((s, i) => {
                const Icon = s.icon;
                return (
                  <article className="lp-step" key={s.title}>
                    <div className="lp-step-no">{i + 1}</div>
                    <Icon className="lp-step-ico" size={26} />
                    <h3>{s.title}</h3>
                    <p>{s.text}</p>
                  </article>
                );
              })}
            </div>
          </div>
        </section>

        <section className="lp-section lp-benefits" id="benefits">
          <div className="lp-wrap">
            <div className="lp-head">
              <h2>Good for shoppers. Good for shops.</h2>
              <p>When neighbours find each other, both sides win.</p>
            </div>

            <div className="lp-benefit-grid">
              <div className="lp-benefit">
                <div className="lp-benefit-top">
                  <i><ShoppingBag size={24} /></i>
                  <div><h3>For customers</h3><span>Spend less, discover more</span></div>
                </div>
                <ul>
                  {CUSTOMER_BENEFITS.map(b => (
                    <li key={b.title}><Check /><div><strong>{b.title}</strong><span>{b.text}</span></div></li>
                  ))}
                </ul>
              </div>

              <div className="lp-benefit biz">
                <div className="lp-benefit-top">
                  <i><TrendingUp size={24} /></i>
                  <div><h3>For businesses</h3><span>More footfall, less guesswork</span></div>
                </div>
                <ul>
                  {BUSINESS_BENEFITS.map(b => (
                    <li key={b.title}><Check /><div><strong>{b.title}</strong><span>{b.text}</span></div></li>
                  ))}
                </ul>
              </div>
            </div>
          </div>
        </section>

        <section className="lp-section">
          <div className="lp-wrap">
            <div className="lp-final">
              <h2>Your neighbourhood is waiting.</h2>
              <p>Create a free account in under a minute and see what is on offer near you.</p>
              <a className="lp-btn" href="#auth">Create your account <ArrowRight size={18} /></a>
            </div>
            <footer className="lp-footer"><span>© 2026 DealBridge</span><span>Discover local. Support local.</span></footer>
          </div>
        </section>

        <div className="lp-mobile-bar">
          <span>Local deals near you</span>
          <a href="#auth">Get started</a>
        </div>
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
            return (
              <button key={item.id} className={`nav-item ${tab === item.id ? "selected" : ""}`} onClick={() => { setTab(item.id); setMobileMenu(false); }}>
                <Icon size={19} />{item.label}<ChevronRight className="nav-chevron" size={15} />
              </button>
            );
          })}
        </nav>
        <div className="sidebar-bottom">
          <div className="profile-mini">
            <div className="avatar">{user.full_name.charAt(0).toUpperCase()}</div>
            <div className="profile-info"><strong>{user.full_name}</strong><span>{user.role.replace("_", " ")}</span></div>
          </div>
          <button className="nav-item logout-button" onClick={logout}><LogOut size={18} /> Sign out</button>
        </div>
      </aside>

      {mobileMenu && <button className="mobile-overlay" onClick={() => setMobileMenu(false)} aria-label="Close menu" />}

      <main className="main-area">
        <header className="topbar">
          <button className="mobile-menu-button" onClick={() => setMobileMenu(!mobileMenu)}>{mobileMenu ? <X /> : <Menu />}</button>
          <div>
            <div className="topbar-title">
              {user.role === "CUSTOMER" ? "Discover local deals" :
               user.role === "BUSINESS_OWNER" ? "Business workspace" :
               "Admin control centre"}
            </div>
            <div className="topbar-subtitle">Good to see you, {user.full_name.split(" ")[0]}</div>
          </div>
          <div className="topbar-right"><span className="role-pill">{user.role.replace("_", " ")}</span><div className="avatar">{user.full_name.charAt(0).toUpperCase()}</div></div>
        </header>

        <div className="content-area">
          {message && <div className="alert success-alert"><CheckCircle size={17} />{message}<button onClick={() => setMessage("")}>×</button></div>}
          {error && <div className="alert error-alert">{error}<button onClick={() => setError("")}>×</button></div>}
<div className="map-panel">
  <div className="map-heading">
    <strong>Explore businesses across India</strong>
    <span>
      {mapLoading
        ? "Loading businesses..."
        : `${mapBusinesses.length} businesses`}
    </span>
  </div>

  <MapContainer
    center={[22.9734, 78.6569]}
    zoom={5}
    scrollWheelZoom={true}
    className="deal-map"
  >
    <TileLayer
      attribution='&copy; <a href="https://www.openstreetmap.org/copyright">OpenStreetMap</a>'
      url="https://{s}.tile.openstreetmap.org/{z}/{x}/{y}.png"
    />

   <MarkerClusterGroup>
  {mapBusinesses.map(business => {
    const latitude = Number(business.latitude);
    const longitude = Number(business.longitude);

    if (
      !Number.isFinite(latitude) ||
      !Number.isFinite(longitude) ||
      latitude < -90 ||
      latitude > 90 ||
      longitude < -180 ||
      longitude > 180
    ) {
      return null;
    }

    return (
      <Marker
        key={business.id}
        position={[latitude, longitude]}
      >
        <Popup>
          <div>
            <strong>{business.name}</strong>
            <br />
            {business.category || "Business"}
            <br />
            {business.address}
            <br />
            {[business.city, business.state]
              .filter(Boolean)
              .join(", ")}

            {business.description && (
              <>
                <br />
                <span>{business.description}</span>
              </>
            )}
          </div>
        </Popup>
      </Marker>
    );
  })}
</MarkerClusterGroup>
  </MapContainer>
</div>
          
          
{/* CUSTOMER: DISCOVER */}
{user.role === "CUSTOMER" && tab === "discover" && <>
  <div className="page-heading">
    <div>
      <span className="eyebrow">LOCAL DISCOVERY</span>
      <h1>Deals around you</h1>
      <p>Explore offers from businesses in your neighbourhood.</p>
    </div>
    <button className="outline-button" onClick={() => loadNearbyDeals()}>
      <RefreshCw size={16} /> Refresh
    </button>
  </div>

  <div className="location-panel">
    <div className="location-icon">
      <MapPin size={22} />
    </div>

    <div className="location-text">
      <strong>Your discovery area</strong>
      <span>{location[0].toFixed(4)}, {location[1].toFixed(4)}</span>
    </div>

    <select
      value={radius}
      onChange={e => {
        const value = Number(e.target.value);
        setRadius(value);
        loadNearbyDeals(location[0], location[1], value);
      }}
    >
      <option value={1}>1 km</option>
      <option value={3}>3 km</option>
      <option value={5}>5 km</option>
      <option value={10}>10 km</option>
      <option value={20}>20 km</option>
    </select>

    <button className="primary-button gps-button" onClick={getGPSLocation}>
      <LocateFixed size={17} /> Use my GPS
    </button>
  </div>

  <div className="search-row">
    <div className="search-box">
      <Search size={19} />
      <input
        value={searchText}
        onChange={e => setSearchText(e.target.value)}
        placeholder="Search deals, shops or cities..."
      />
    </div>
    <span className="results-count">
      {filteredDeals.length} deals found
    </span>
  </div>

  <div className="discover-grid">
    <div className="deal-grid">
      {loading && (
        <div className="empty-state">Loading nearby deals...</div>
      )}

      {!loading && filteredDeals.length === 0 && (
        <div className="empty-state">
          <Gift size={35} />
          <h3>No active deals nearby</h3>
          <p>Try increasing your search radius or check again later.</p>
        </div>
      )}

      {filteredDeals.map(deal => (
        <article className="deal-card" key={deal.deal_id}>
          <div className="deal-card-top">
            <span className="deal-tag">
              {deal.discount_type === "PERCENTAGE"
                ? `${deal.discount_value}% OFF`
                : deal.discount_type === "FIXED"
                  ? `₹${deal.discount_value} OFF`
                  : "SPECIAL OFFER"}
            </span>

            <span className="distance">
              <MapPin size={13} />
              {Number(deal.distance_km).toFixed(1)} km
            </span>
          </div>

          <div className="deal-art">
            <Gift size={34} />
          </div>

          <div className="deal-card-body">
            <h3>{deal.title}</h3>
            <strong className="business-name">{deal.business_name}</strong>

            <p>
              {deal.description || "Discover this exclusive local offer."}
            </p>

            <div className="deal-address">
              <MapPin size={14} />
              {deal.address}
            </div>

            <div className="deal-footer">
              <span>
                <Clock size={14} />
                Until {new Date(deal.expires_at).toLocaleDateString()}
              </span>

              <div className="deal-card-actions">
                <button
                  type="button"
                  className="outline-button"
                  onClick={() => setReviewsBusinessId(deal.business_id)}
                >
                  View Reviews
                </button>

                <button
                  type="button"
                  className="primary-button claim-button"
                  onClick={() => claimCoupon(deal.deal_id)}
                >
                  Claim
                </button>
              </div>
            </div>
          </div>
        </article>
      ))}
    </div>

    
      
    </div>
  
</>}

{/* CUSTOMER: COUPONS */}
{user.role === "CUSTOMER" && tab === "coupons" && <>
  <div className="page-heading">
    <div>
      <span className="eyebrow">YOUR REWARDS</span>
      <h1>My coupons</h1>
      <p>All your claimed local offers in one place.</p>
    </div>
    <button className="outline-button" onClick={loadCoupons}>
      <RefreshCw size={16} /> Refresh
    </button>
  </div>

  <div className="stat-row">
    <StatCard
      title="Total coupons"
      value={coupons.length}
      icon={<Ticket />}
    />
    <StatCard
      title="Available"
      value={coupons.filter(c => c.status === "CLAIMED").length}
      icon={<Gift />}
    />
    <StatCard
      title="Redeemed"
      value={coupons.filter(c => c.status === "REDEEMED").length}
      icon={<CheckCircle />}
    />
  </div>

  <div className="table-card">
    <div className="table-title">Coupon history</div>

    {coupons.length === 0 ? (
      <div className="empty-state">
        You haven't claimed any coupons yet.
      </div>
    ) : (
      <div className="table-scroll">
        <table>
          <thead>
            <tr>
              <th>Deal</th>
              <th>Business</th>
              <th>Coupon code & QR</th>
              <th>Status</th>
            </tr>
          </thead>

          <tbody>
            {coupons.map(c => (
              <tr key={c.id}>
                <td>{c.deal_title}</td>

                <td>{c.business_name}</td>

                <td>
                  <div className="coupon-code-cell">
                    <code>{c.coupon_code}</code>

                    {c.status === "CLAIMED" && (
                      <CouponQRCode couponCode={c.coupon_code} />
                    )}
                  </div>
                </td>

                <td>
                  <Status value={c.status} />
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    )}
  </div>
</>}


          {/* BUSINESS: REGISTERED BUSINESSES */}
          {user.role === "BUSINESS_OWNER" && tab === "business" && <>
            <div className="page-heading">
              <div><span className="eyebrow">MERCHANT WORKSPACE</span><h1>My businesses</h1><p>Register and manage your local business locations.</p></div>
              <button className="outline-button" onClick={loadBusinesses}><RefreshCw size={16} /> Refresh</button>
            </div>

            <div className="form-card">
              <div className="section-title"><Store size={20} /> Register a business</div>
              <p className="muted">Your business will be reviewed by DealBridge administration.</p>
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

            <div className="table-card">
              <div className="table-title">Registered businesses</div>
              {businesses.length === 0 ? <div className="empty-state">No businesses registered yet.</div> :
                <div className="table-scroll"><table><thead><tr><th>Business</th><th>Address</th><th>Status</th></tr></thead>
                  <tbody>{businesses.map(b => <tr key={b.id}><td>{b.name}</td><td>{b.address}</td><td><Status value={b.verification_status} /></td></tr>)}</tbody>
                </table></div>}
            </div>
          </>}

          {/* BUSINESS: DEAL MANAGEMENT */}
          {user.role === "BUSINESS_OWNER" && tab === "deals" && <>
            <div className="page-heading">
              <div><span className="eyebrow">OFFER MANAGEMENT</span><h1>Create a deal</h1><p>Publish an offer for customers near your business.</p></div>
            </div>

            <div className="form-card narrow-card">
              <div className="section-title"><Tag size={20} /> New offer</div>
              <form onSubmit={createDeal} className="form-stack">
                <div className="field"><label>Select approved business</label><select required value={dealForm.businessId} onChange={e => setDealForm({ ...dealForm, businessId: e.target.value })}><option value="">Choose a business</option>{businesses.filter(b => b.verification_status === "APPROVED").map(b => <option key={b.id} value={b.id}>{b.name}</option>)}</select></div>
                <Field label="Offer title" value={dealForm.title} onChange={v => setDealForm({ ...dealForm, title: v })} required />
                <div className="field"><label>Description</label><textarea value={dealForm.description} onChange={e => setDealForm({ ...dealForm, description: e.target.value })} /></div>
                <div className="form-grid">
                  <div className="field"><label>Discount type</label><select value={dealForm.discountType} onChange={e => setDealForm({ ...dealForm, discountType: e.target.value })}><option value="PERCENTAGE">Percentage</option><option value="FIXED">Fixed amount</option><option value="SPECIAL">Special offer</option></select></div>
                  {dealForm.discountType !== "SPECIAL" && <Field label="Discount value" inputType="number" value={dealForm.discountValue} onChange={v => setDealForm({ ...dealForm, discountValue: v })} required />}
                </div>
                <Field label="Terms and conditions" value={dealForm.terms} onChange={v => setDealForm({ ...dealForm, terms: v })} />
                <div className="form-grid">
                  <Field label="Starts at" inputType="datetime-local" value={dealForm.startsAt} onChange={v => setDealForm({ ...dealForm, startsAt: v })} required />
                  <Field label="Expires at" inputType="datetime-local" value={dealForm.expiresAt} onChange={v => setDealForm({ ...dealForm, expiresAt: v })} required />
                </div>
                <Field label="Maximum coupon claims (optional)" inputType="number" value={dealForm.totalClaimLimit} onChange={v => setDealForm({ ...dealForm, totalClaimLimit: v })} />
                <button className="primary-button full-button"><Plus size={17} /> Submit deal for approval</button>
              </form>
            </div>
          </>}

          {/* BUSINESS: SUBSCRIPTION DASHBOARD */}
          {user.role === "BUSINESS_OWNER" && tab === "subscriptions" && <>
            <div className="page-heading">
              <div>
                <span className="eyebrow">BUSINESS GROWTH</span>
                <h1>Subscriptions & plans</h1>
                <p>Manage your business plans, trial and deal limits.</p>
              </div>
              <button className="outline-button" onClick={loadSubscriptions} disabled={subscriptionLoading}>
                <RefreshCw size={16} /> Refresh
              </button>
            </div>

            {subscriptionLoading && <div className="empty-state">Loading subscription information...</div>}

            {!subscriptionLoading && subscriptions.length === 0 && (
              <div className="empty-state">
                <CreditCard size={35} />
                <h3>No business subscription found</h3>
                <p>Register a business and check its subscription here.</p>
                <button className="primary-button" onClick={() => setTab("business")}>Go to businesses</button>
              </div>
            )}

            {!subscriptionLoading && subscriptions.map(sub => {
              const usedDeals = subscriptionDeals.filter(deal =>
                Number(deal.business_id) === Number(sub.business_id) &&
                ["PENDING", "ACTIVE"].includes(String(deal.status).toUpperCase())
              ).length;

              const dealLimit = Number(sub.max_active_deals) || 0;
              const progress = dealLimit > 0 ? Math.min(100, (usedDeals / dealLimit) * 100) : 0;

              const isTrial = sub.subscription_status === "TRIALING";
              const isExpired = sub.subscription_status === "EXPIRED";
              const trialEnd = sub.trial_ends_at ? new Date(sub.trial_ends_at) : null;
              const remainingMs = trialEnd ? trialEnd.getTime() - Date.now() : 0;
              const daysRemaining = isTrial
                ? Math.max(0, Math.ceil(remainingMs / (1000 * 60 * 60 * 24)))
                : 0;

              return (
                <div className="subscription-dashboard" key={sub.business_id}>
                  <div className="form-card subscription-current">
                    <div className="subscription-topline">
                      <div>
                        <span className="eyebrow">CURRENT SUBSCRIPTION</span>
                        <h2>{sub.business_name}</h2>
                        <p className="muted">{sub.verification_status} business</p>
                      </div>
                      <Status value={sub.subscription_status} />
                    </div>

                    <div className="subscription-plan-highlight">
                      <div className="subscription-plan-icon"><Crown size={26} /></div>
                      <div>
                        <span className="muted">Your current plan</span>
                        <h2>{sub.plan_name}</h2>
                        <strong className="subscription-price">
                          ₹{Number(sub.monthly_price).toLocaleString("en-IN")}
                          <small>/month</small>
                        </strong>
                      </div>
                    </div>

                    {isTrial && (
                      <div className="trial-notice">
                        <Clock size={21} />
                        <div>
                          <strong>{daysRemaining} days remaining in your Growth trial</strong>
                          <p>
                            Trial ends: {trialEnd?.toLocaleString("en-IN", { dateStyle: "medium", timeStyle: "short" })}
                          </p>
                        </div>
                      </div>
                    )}

                    {isExpired && (
                      <div className="trial-notice expired-notice">
                        <AlertCircle size={21} />
                        <div>
                          <strong>Your previous subscription has expired</strong>
                          <p>Your current entitlements are based on the Basic plan.</p>
                        </div>
                      </div>
                    )}

                    <div className="deal-usage-section">
                      <div className="usage-heading">
                        <div>
                          <span className="muted">Deal usage</span>
                          <h3>{usedDeals} / {dealLimit.toLocaleString("en-IN")} deals</h3>
                        </div>
                        <span className="usage-remaining">{Math.max(0, dealLimit - usedDeals)} remaining</span>
                      </div>

                      <div className="usage-track">
                        <div className="usage-fill" style={{ width: `${progress}%` }} />
                      </div>

                      <p className="muted usage-caption">Pending and active deals count towards your plan limit.</p>
                    </div>

                    <div className="subscription-features">
                      <div><Check size={17} /> Up to {dealLimit.toLocaleString("en-IN")} pending and active deals</div>
                      <div className={Number(sub.priority_listing) ? "" : "feature-disabled"}>
                        {Number(sub.priority_listing) ? <Check size={17} /> : <X size={17} />}
                        Priority listing
                      </div>
                      <div className={Number(sub.advanced_analytics) ? "" : "feature-disabled"}>
                        {Number(sub.advanced_analytics) ? <Check size={17} /> : <X size={17} />}
                        Advanced analytics
                      </div>
                    </div>

                    <div className="subscription-date-row">
                      <CalendarDays size={17} />
                      <span>
                        {isTrial
                          ? `Trial started: ${sub.trial_started_at ? new Date(sub.trial_started_at).toLocaleDateString("en-IN") : "Not available"}`
                          : sub.current_period_end
                            ? `Current period ends: ${new Date(sub.current_period_end).toLocaleDateString("en-IN")}`
                            : "No paid billing period recorded"}
                      </span>
                    </div>
                  </div>
                </div>
              );
            })}

            {!subscriptionLoading && plans.length > 0 && subscriptions.length > 0 && (
              <>
                <div className="page-heading plan-heading">
                  <div>
                    <span className="eyebrow">CHOOSE YOUR PLAN</span>
                    <h1>Plans for every business</h1>
                    <p>Choose which business you want to upgrade or manage.</p>
                  </div>
                </div>

                <div className="form-card">
                  <div className="field">
                    <label htmlFor="subscription-business">Select business for plan purchase</label>
                    <select
                      id="subscription-business"
                      value={selectedBusinessId}
                      onChange={e => setSelectedBusinessId(e.target.value ? Number(e.target.value) : "")}
                    >
                      {subscriptions.map(sub => (
                        <option key={sub.business_id} value={sub.business_id}>{sub.business_name}</option>
                      ))}
                    </select>
                  </div>

                  {selectedSubscription && (
                    <p className="muted">
                      Selected: <strong>{selectedSubscription.business_name}</strong>
                      {" · "}Current plan: <strong>{selectedSubscription.plan_name}</strong>
                      {" · "}Status: <strong>{selectedSubscription.subscription_status}</strong>
                    </p>
                  )}
                </div>

                <div className="plan-grid">
                  {plans.map(plan => {
                    const current = selectedSubscription?.plan_code === plan.plan_code;
                    const paid = Number(plan.monthly_price) > 0;
                    const isEnterprise = plan.plan_code === "ENTERPRISE";
                    const isProcessing = payingPlan === plan.plan_code;
                    const isChanging = changingPlan === Number(selectedBusinessId);

                    return (
                      <article className={`plan-card ${current ? "plan-current" : ""}`} key={plan.id}>
                        {current && <span className="plan-current-label">CURRENT PLAN</span>}

                        <div className="plan-icon">
                          {plan.plan_code === "BASIC" ? <Store size={23} /> :
                           plan.plan_code === "GROWTH" ? <TrendingUp size={23} /> :
                           plan.plan_code === "PREMIUM" ? <Crown size={23} /> :
                           <Building2 size={23} />}
                        </div>

                        <h3>{plan.plan_name}</h3>

                        <div className="plan-price">
                          {isEnterprise ? "Custom" : `₹${Number(plan.monthly_price).toLocaleString("en-IN")}`}
                          <small>{isEnterprise ? " pricing" : "/month"}</small>
                        </div>

                        <p className="plan-deal-count">{Number(plan.max_active_deals).toLocaleString("en-IN")} deals</p>

                        <div className="plan-feature-list">
                          <div><Check size={16} /> Deal creation limit</div>
                          <div className={Number(plan.priority_listing) ? "" : "feature-disabled"}>
                            {Number(plan.priority_listing) ? <Check size={16} /> : <X size={16} />}
                            Priority listing
                          </div>
                          <div className={Number(plan.advanced_analytics) ? "" : "feature-disabled"}>
                            {Number(plan.advanced_analytics) ? <Check size={16} /> : <X size={16} />}
                            Advanced analytics
                          </div>
                        </div>

                        {current ? (
                          <button className="outline-button plan-action" disabled>
                            <CheckCircle size={16} /> Current plan
                          </button>
                        ) : isEnterprise ? (
                          <button className="outline-button plan-action" disabled>Contact DealBridge</button>
                        ) : paid ? (
                          <button
                            className="primary-button plan-action"
                            disabled={!selectedBusinessId || payingPlan !== null || changingPlan !== null}
                            onClick={() => {
                              if (selectedBusinessId) {
                                startManualPayment(Number(selectedBusinessId), plan.plan_code, plan.plan_name);
                              }
                            }}
                          >
                            <CreditCard size={16} />
                            {isProcessing
                              ? "Opening payment..."
                              : payingPlan !== null
                                ? "Please wait..."
                                : `Pay ₹${Number(plan.monthly_price).toLocaleString("en-IN")}`}
                          </button>
                        ) : (
                          <button
                            className="outline-button plan-action"
                            disabled={!selectedBusinessId || changingPlan !== null || payingPlan !== null}
                            onClick={() => {
                              if (selectedBusinessId) selectBasicPlan(Number(selectedBusinessId));
                            }}
                          >
                            {isChanging ? "Updating..." : "Switch to Basic"}
                          </button>
                        )}
                      </article>
                    );
                  })}
                </div>
              </>
            )}

            <div className="subscription-footnote">
              <ShieldCheck size={17} />
              <span>Payments are processed securely through Razorpay. Your subscription is activated only after server-side payment verification. Paid plans currently provide one-month access per successful payment.</span>
            </div>
          </>}

          {/* BUSINESS: COUPON REDEMPTION */}
          {user.role === "BUSINESS_OWNER" && tab === "redeem" && <>
            <div className="page-heading">
              <div><span className="eyebrow">COUPON VERIFICATION</span><h1>Redeem a coupon</h1><p>Verify a customer's coupon when they visit your shop.</p></div>
            </div>
            <div className="form-card narrow-card redeem-card">
              <div className="redeem-icon"><Ticket size={35} /></div>
              <h2>Verify coupon code</h2>
              <p className="muted">Enter the unique code displayed on the customer's phone.</p>
              <CouponQRScanner
  onScan={(code) => {
    setRedeemCode(code);
    notify("QR scanned successfully. Verify the coupon to redeem it.");
  }}
/>
              <form onSubmit={redeemCoupon} className="form-stack">
                <Field label="Coupon code" value={redeemCode} onChange={setRedeemCode} required placeholder="DB-XXXXXXXXXXXX" />
                <button className="primary-button full-button"><CheckCircle size={18} /> Verify and redeem</button>
              </form>
            </div>
          </>}

          {/* ADMIN */}
          {user.role === "ADMIN" && tab === "admin" && (
            <>
              {adminView === "dashboard" ? (
                <>
                  <div className="page-heading">
                    <div>
                      <span className="eyebrow">PLATFORM MANAGEMENT</span>
                      <h1>Admin dashboard</h1>
                      <p>Monitor activity and manage business and deal approvals.</p>
                    </div>
                    <button className="outline-button" onClick={loadAdmin}><RefreshCw size={16} /> Refresh</button>
                  </div>

                  <div className="stat-row admin-stats">
                    <StatCard title="Total users" value={stats.users ?? 0} icon={<User />} onClick={() => openAdminList("users")} />
                    <StatCard title="Businesses" value={stats.businesses ?? 0} icon={<Store />} onClick={() => openAdminList("businesses")} />
                    <StatCard title="Pending shops" value={stats.pendingBusinesses ?? 0} icon={<Clock />} onClick={() => openAdminList("pendingBusinesses")} />
                    <StatCard title="Total deals" value={stats.deals ?? 0} icon={<Tag />} onClick={() => openAdminList("deals")} />
                    <StatCard title="Pending deals" value={stats.pendingDeals ?? 0} icon={<Ticket />} onClick={() => openAdminList("pendingDeals")} />
                    <StatCard title="Coupons" value={stats.coupons ?? 0} icon={<Gift />} onClick={() => openAdminList("coupons")} />
                  </div>

                  <div className="table-card">
                    <div className="table-title">Pending business approvals ({pendingBusinesses.length})</div>
                    {pendingBusinesses.length === 0 ? (
                      <div className="empty-state">No pending business approvals.</div>
                    ) : (
                      <div className="table-scroll">
                        <table>
                          <thead><tr><th>Business</th><th>Address</th><th>Owner</th><th>Actions</th></tr></thead>
                          <tbody>
                            {pendingBusinesses.map(b => (
                              <tr key={b.id}>
                                <td>{b.name}</td>
                                <td>{b.address}</td>
                                <td>{(b as Business & { owner_name?: string }).owner_name}</td>
                                <td>
                                  <div className="action-group">
                                    <button className="approve-button" onClick={() => updateBusinessStatus(b.id, "APPROVED")}>Approve</button>
                                    <button className="reject-button" onClick={() => updateBusinessStatus(b.id, "REJECTED")}>Reject</button>
                                  </div>
                                </td>
                              </tr>
                            ))}
                          </tbody>
                        </table>
                      </div>
                    )}
                  </div>

                  <div className="table-card">
                    <div className="table-title">Pending deal approvals ({pendingDeals.length})</div>
                    {pendingDeals.length === 0 ? (
                      <div className="empty-state">No pending deals.</div>
                    ) : (
                      <div className="table-scroll">
                        <table>
                          <thead><tr><th>Deal</th><th>Business</th><th>Actions</th></tr></thead>
                          <tbody>
                            {pendingDeals.map(deal => {
                              const item = deal as { id: number; title: string; business_name: string };
                              return (
                                <tr key={item.id}>
                                  <td>{item.title}</td>
                                  <td>{item.business_name}</td>
                                  <td>
                                    <div className="action-group">
                                      <button className="approve-button" onClick={() => updateDealStatus(item.id, "ACTIVE")}>Approve</button>
                                      <button className="reject-button" onClick={() => updateDealStatus(item.id, "REJECTED")}>Reject</button>
                                    </div>
                                  </td>
                                </tr>
                              );
                            })}
                          </tbody>
                        </table>
                      </div>
                    )}
                  </div>
                </>
              ) : (
                <>
                  <div className="page-heading">
                    <div>
                      <span className="eyebrow">PLATFORM MANAGEMENT</span>
                      <h1>
                        {{
                          users: "All Users",
                          businesses: "All Businesses",
                          pendingBusinesses: "Pending Businesses",
                          deals: "All Deals",
                          pendingDeals: "Pending Deals",
                          coupons: "All Coupons",
                          dashboard: "Admin Dashboard",
                        }[adminView]}
                      </h1>
                      <p>Search and manage platform records.</p>
                    </div>
                    <button className="outline-button" onClick={returnToAdminDashboard}>← Back to Dashboard</button>
                  </div>

                  <div className="table-card">
                    <div className="table-title">Total records: {adminPagination.total}</div>

                    <div style={{ padding: "16px" }}>
                      <input
                        type="search"
                        placeholder="Search records..."
                        value={adminSearch}
                        onChange={(e) => searchAdminList(e.target.value)}
                        style={{ width: "100%", maxWidth: "420px" }}
                      />
                    </div>

                    {adminListLoading ? (
                      <div className="empty-state">Loading records...</div>
                    ) : adminRecords.length === 0 ? (
                      <div className="empty-state">No records found.</div>
                    ) : (
                      <div className="table-scroll">
                        <table>
                          <thead>
                            <tr>
                              {(adminColumns)[adminView].map(([key, label]) => (
                                <th key={key}>{label}</th>
                              ))}
                              {adminView === "pendingBusinesses" || adminView === "pendingDeals" ? <th>Actions</th> : null}
                            </tr>
                          </thead>
                          <tbody>
                            {adminRecords.map((record, index) => (
                              <tr key={String(record.id ?? index)}>
                                {(adminColumns)[adminView].map(([key]) => (
                                  <td key={key}>{String(record[key] ?? "—")}</td>
                                ))}

                                {adminView === "pendingBusinesses" ? (
                                  <td>
                                    <div className="action-group">
                                      <button className="approve-button" onClick={() => updateBusinessStatus(Number(record.id), "APPROVED")}>Approve</button>
                                      <button className="reject-button" onClick={() => updateBusinessStatus(Number(record.id), "REJECTED")}>Reject</button>
                                    </div>
                                  </td>
                                ) : null}

                                {adminView === "pendingDeals" ? (
                                  <td>
                                    <div className="action-group">
                                      <button className="approve-button" onClick={() => updateDealStatus(Number(record.id), "ACTIVE")}>Approve</button>
                                      <button className="reject-button" onClick={() => updateDealStatus(Number(record.id), "REJECTED")}>Reject</button>
                                    </div>
                                  </td>
                                ) : null}
                              </tr>
                            ))}
                          </tbody>
                        </table>
                      </div>
                    )}

                    <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", gap: "12px", padding: "16px", flexWrap: "wrap" }}>
                      <span>Page {adminPagination.page} of {adminPagination.totalPages}</span>
                      <div className="action-group">
                        <button className="outline-button" disabled={adminPage <= 1 || adminListLoading} onClick={() => changeAdminPage(adminPage - 1)}>Previous</button>
                        <button className="outline-button" disabled={adminPage >= adminPagination.totalPages || adminListLoading} onClick={() => changeAdminPage(adminPage + 1)}>Next</button>
                      </div>
                    </div>
                  </div>
                </>
              )}
            </>
          )}

          {/* BUSINESS REVIEWS PANEL */}
          {reviewsBusinessId !== null && (
            <ReviewsPanel
              businessId={reviewsBusinessId}
              token={token}
              userId={user.id}
              userRole={user.role}
              onClose={() => setReviewsBusinessId(null)}
            />
          )}

          <footer className="app-footer"><span>© 2026 DealBridge</span><span>Discover local. Support local.</span></footer>
        </div>
      </main>
    </div>
  );
}
function CouponQRCode({ couponCode }: { couponCode: string }) {
  const [qrImage, setQrImage] = useState("");
  const [qrLoading, setQrLoading] = useState(true);
  const [qrError, setQrError] = useState("");

  useEffect(() => {
    let cancelled = false;

    const generateQR = async () => {
      try {
        setQrLoading(true);
        setQrError("");

        const image = await QRCode.toDataURL(couponCode, {
          width: 240,
          margin: 2,
          errorCorrectionLevel: "H",
        });

        if (!cancelled) {
          setQrImage(image);
        }
      } catch {
        if (!cancelled) {
          setQrError("Unable to generate QR code.");
        }
      } finally {
        if (!cancelled) {
          setQrLoading(false);
        }
      }
    };

    generateQR();

    return () => {
      cancelled = true;
    };
  }, [couponCode]);

  const downloadQR = () => {
    if (!qrImage) return;

    const link = document.createElement("a");
    link.href = qrImage;
    link.download = `DealBridge-${couponCode}.png`;
    link.click();
  };

  return (
    <div className="coupon-qr">
      {qrLoading && <p>Generating QR code...</p>}

      {qrError && <p className="error-text">{qrError}</p>}

      {qrImage && (
        <>
          <img
            src={qrImage}
            alt={`QR code for coupon ${couponCode}`}
            width={180}
            height={180}
          />

          <button
            type="button"
            className="outline-button"
            onClick={downloadQR}
          >
            Download QR
          </button>
        </>
      )}
    </div>
  );
}
function CouponQRScanner({
  onScan,
}: {
  onScan: (code: string) => void;
}) {
  const [scannerError, setScannerError] = useState("");

  useEffect(() => {
    const scanner = new Html5QrcodeScanner(
      "dealbridge-qr-reader",
      {
        fps: 10,
        qrbox: {
          width: 250,
          height: 250,
        },
        rememberLastUsedCamera: true,
      },
      false
    );

    scanner.render(
      (decodedText) => {
        const couponCode = decodedText.trim();

        if (couponCode) {
          onScan(couponCode);
          scanner.clear().catch(() => {});
        }
      },
      () => {
        // Ignore individual frame scanning errors.
      }
    );

    return () => {
      scanner.clear().catch(() => {});
    };
  }, [onScan]);

  return (
    <div className="coupon-scanner">
      <h3>Scan customer QR code</h3>

      <p className="muted">
        Allow camera access and position the customer's QR code inside the box.
      </p>

      {scannerError && (
        <p className="error-text">{scannerError}</p>
      )}

      <div id="dealbridge-qr-reader" />
    </div>
  );
}
function Field({ label, value, onChange, required = false, inputType = "text", placeholder = "" }: {
  label: string;
  value: string;
  onChange: (value: string) => void;
  required?: boolean;
  inputType?: string;
  placeholder?: string;
}) {
  return (
    <div className="field">
      <label>{label}</label>
      <input type={inputType} value={value} onChange={e => onChange(e.target.value)} required={required} placeholder={placeholder} />
    </div>
  );
}

function StatCard({ title, value, icon, onClick }: {
  title: string;
  value: number;
  icon: React.ReactNode;
  onClick?: () => void;
}) {
  return (
    <button
      type="button"
      className="stat-card"
      onClick={onClick}
      disabled={!onClick}
      aria-label={`${title}: ${value}. Click to view details`}
      style={{
        width: "100%",
        textAlign: "left",
        font: "inherit",
        color: "inherit",
        cursor: onClick ? "pointer" : "default",
        border: "none",
      }}
    >
      <div className="stat-icon">{icon}</div>
      <div>
        <span>{title}</span>
        <strong>{value}</strong>
      </div>
    </button>
  );
}

function Status({ value }: { value: string }) {
  return <span className={`status-pill status-${value.toLowerCase()}`}>{value.replace("_", " ")}</span>;

}
export default App;