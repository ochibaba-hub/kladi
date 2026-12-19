/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */
import { BrowserRouter, Navigate, Route, Routes } from 'react-router-dom';
import { AuthProvider } from './context/AuthContext';
import { CartProvider } from './context/CartContext';
import { ErrorBoundary, Layout } from './components/Layout';
import HomePage from './pages/HomePage';
import StylistPage from './pages/StylistPage';
import AvatarStudioPage from './pages/AvatarStudioPage';
import MarketplacePage from './pages/MarketplacePage';
import ProductDetailPage from './pages/ProductDetailPage';
import DiscoveryPage from './pages/DiscoveryPage';
import { CartPage, CheckoutPage } from './pages/CartCheckoutPage';
import OrdersPage from './pages/OrdersPage';
import SellerHubPage from './pages/SellerHubPage';
import AdminConsolePage from './pages/AdminConsolePage';
import { AccountPage, AuthPage } from './pages/AccountAuthPage';

export default function App() {
  return (
    <ErrorBoundary>
      <BrowserRouter>
        <AuthProvider>
          <CartProvider>
            <Layout>
              <Routes>
                <Route path="/" element={<StylistPage />} />
                <Route path="/home" element={<HomePage />} />
                <Route path="/stylist" element={<StylistPage />} />
                <Route path="/avatar" element={<AvatarStudioPage />} />
                <Route path="/marketplace" element={<MarketplacePage />} />
                <Route path="/product/:id" element={<ProductDetailPage />} />
                <Route path="/discovery" element={<DiscoveryPage />} />
                <Route path="/cart" element={<CartPage />} />
                <Route path="/checkout" element={<CheckoutPage />} />
                <Route path="/orders" element={<OrdersPage />} />
                <Route path="/seller" element={<SellerHubPage />} />
                <Route path="/admin" element={<AdminConsolePage />} />
                <Route path="/account" element={<AccountPage />} />
                <Route path="/auth" element={<AuthPage />} />
                <Route path="*" element={<Navigate to="/" replace />} />
              </Routes>
            </Layout>
          </CartProvider>
        </AuthProvider>
      </BrowserRouter>
    </ErrorBoundary>
  );
}
