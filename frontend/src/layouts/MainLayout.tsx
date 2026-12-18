import {
  AimOutlined,
  BarChartOutlined,
  CarOutlined,
  ConsoleSqlOutlined,
  DashboardOutlined,
  HistoryOutlined,
  IdcardOutlined,
  LogoutOutlined,
  MenuFoldOutlined,
  MenuUnfoldOutlined,
  NodeIndexOutlined,
  SettingOutlined,
  TeamOutlined,
  UserOutlined,
  WifiOutlined,
} from '@ant-design/icons';
import { Avatar, Badge, Button, Drawer, Dropdown, Grid, Layout, Menu, Tag, Tooltip, Typography } from 'antd';
import { useMemo, useState, type ReactNode } from 'react';
import { Outlet, useLocation, useNavigate } from 'react-router-dom';
import { useAuth } from '../features/auth/AuthProvider';
import { useResyncOnReconnect, useSocketStatus } from '../hooks/useSocket';
import type { Role } from '../types';
import { ROLE_LABEL } from '../utils/constants';

interface NavItem {
  key: string;
  label: string;
  icon: ReactNode;
  roles: Role[];
}

const ALL: Role[] = ['ADMIN', 'DISPATCHER', 'DRIVER'];
export const NAV: NavItem[] = [
  { key: '/', label: 'Tổng quan', icon: <DashboardOutlined />, roles: ALL },
  { key: '/tracking', label: 'Giám sát trực tuyến', icon: <AimOutlined />, roles: ['ADMIN', 'DISPATCHER'] },
  { key: '/trips', label: 'Quản lý chuyến xe', icon: <NodeIndexOutlined />, roles: ALL },
  { key: '/journeys', label: 'Truy xuất hành trình', icon: <HistoryOutlined />, roles: ALL },
  { key: '/vehicles', label: 'Quản lý phương tiện', icon: <CarOutlined />, roles: ['ADMIN', 'DISPATCHER'] },
  { key: '/drivers', label: 'Quản lý tài xế', icon: <IdcardOutlined />, roles: ['ADMIN', 'DISPATCHER'] },
  { key: '/devices', label: 'Quản lý thiết bị GPS', icon: <WifiOutlined />, roles: ['ADMIN'] },
  { key: '/reports', label: 'Báo cáo thống kê', icon: <BarChartOutlined />, roles: ['ADMIN'] },
  { key: '/users', label: 'Quản lý người dùng', icon: <TeamOutlined />, roles: ['ADMIN'] },
  { key: '/sql', label: 'Truy vấn SQL', icon: <ConsoleSqlOutlined />, roles: ['ADMIN'] },
  { key: '/settings', label: 'Cài đặt hệ thống', icon: <SettingOutlined />, roles: ALL },
];

export function MainLayout() {
  const { user, logout } = useAuth();
  const nav = useNavigate();
  const loc = useLocation();
  const screens = Grid.useBreakpoint();
  const mobile = !screens.lg;
  const [collapsed, setCollapsed] = useState(false);
  const [drawer, setDrawer] = useState(false);
  const connected = useSocketStatus();
  useResyncOnReconnect();

  const items = useMemo(
    () =>
      NAV.filter((n) => user && n.roles.includes(user.role)).map((n) => ({
        key: n.key,
        icon: n.icon,
        label: user?.role === 'DRIVER' && n.key === '/trips' ? 'Chuyến xe của tôi' : n.label,
      })),
    [user],
  );
  const selected = '/' + (loc.pathname.split('/')[1] ?? '');

  const menu = (
    <Menu
      theme="dark"
      mode="inline"
      selectedKeys={[selected]}
      items={items}
      onClick={(e) => {
        nav(e.key);
        setDrawer(false);
      }}
    />
  );
  const brand = (
    <div className="flex h-14 items-center gap-2 px-4 text-white">
      <img src="/favicon.svg" className="h-8 w-8" alt="" />
      {(!collapsed || mobile) && <span className="text-base font-semibold tracking-wide">Taxi TMS</span>}
    </div>
  );

  return (
    <Layout style={{ minHeight: '100vh' }}>
      {mobile ? (
        <Drawer open={drawer} onClose={() => setDrawer(false)} placement="left" size={240} styles={{ body: { padding: 0, background: '#001529' } }} closable={false}>
          {brand}
          {menu}
        </Drawer>
      ) : (
        <Layout.Sider width={240} collapsible collapsed={collapsed} trigger={null} style={{ position: 'sticky', top: 0, height: '100vh' }}>
          {brand}
          {menu}
        </Layout.Sider>
      )}
      <Layout>
        <Layout.Header
          style={{ background: '#fff', padding: '0 16px', height: 56, lineHeight: '56px', position: 'sticky', top: 0, zIndex: 500 }}
          className="flex items-center justify-between shadow-sm"
        >
          <div className="flex items-center gap-2">
            <Button
              type="text"
              icon={mobile || collapsed ? <MenuUnfoldOutlined /> : <MenuFoldOutlined />}
              onClick={() => (mobile ? setDrawer(true) : setCollapsed(!collapsed))}
              aria-label="Thu gọn menu"
            />
            <Typography.Text strong className="hidden sm:inline">
              Hệ thống quản lý chuyến xe & truy xuất hành trình taxi
            </Typography.Text>
          </div>
          <div className="flex items-center gap-3">
            <Tooltip title={connected ? 'Kết nối thời gian thực đang hoạt động' : 'Mất kết nối thời gian thực'}>
              <Badge status={connected ? 'success' : 'error'} text={<span className="hidden md:inline">Realtime</span>} />
            </Tooltip>
            <Dropdown
              menu={{
                items: [
                  { key: 'settings', icon: <SettingOutlined />, label: 'Tài khoản & cài đặt', onClick: () => nav('/settings') },
                  { type: 'divider' },
                  { key: 'logout', icon: <LogoutOutlined />, label: 'Đăng xuất', danger: true, onClick: () => void logout().then(() => nav('/login')) },
                ],
              }}
            >
              <div className="flex cursor-pointer items-center gap-2" style={{ lineHeight: 1.2 }}>
                <Avatar style={{ background: '#1d4ed8' }} icon={<UserOutlined />} />
                <div className="hidden flex-col md:flex">
                  <span className="text-sm font-medium">{user?.fullName}</span>
                  <span>
                    <Tag color="blue" style={{ marginInlineEnd: 0, fontSize: 11 }}>
                      {user ? ROLE_LABEL[user.role] : ''}
                    </Tag>
                  </span>
                </div>
              </div>
            </Dropdown>
          </div>
        </Layout.Header>
        <Layout.Content style={{ padding: loc.pathname === '/tracking' ? 0 : 16 }}>
          <Outlet />
        </Layout.Content>
      </Layout>
    </Layout>
  );
}
