import { Tabs } from 'expo-router';
import { House, MagnifyingGlass, Wallet, Trophy, GearSix } from 'phosphor-react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { useColors } from '@/ui/design-system/ThemeProvider';

export default function TabLayout() {
  const insets = useSafeAreaInsets();
  const colors = useColors();
  const tabBarBottomInset = Math.max(insets.bottom, 16);
  const tabBarDockBottom = insets.bottom > 0 ? 8 : 12;

  return (
    <Tabs
      screenOptions={{
        tabBarHideOnKeyboard: true,
        tabBarActiveTintColor: colors.tabBar.active,
        tabBarInactiveTintColor: colors.tabBar.inactive,
        tabBarStyle: {
          position: 'absolute',
          left: 12,
          right: 12,
          bottom: tabBarDockBottom,
          backgroundColor: colors.tabBar.bg,
          borderTopColor: colors.tabBar.border,
          borderTopWidth: 1,
          borderWidth: 1,
          borderColor: colors.tabBar.border,
          borderRadius: 20,
          elevation: 0,
          shadowColor: '#0B1220',
          shadowOpacity: 0.06,
          shadowRadius: 18,
          shadowOffset: { width: 0, height: 8 },
          paddingTop: 9,
          paddingBottom: tabBarBottomInset,
          height: 68 + tabBarBottomInset,
          overflow: 'hidden',
        },
        tabBarLabelStyle: {
          fontSize: 10,
          fontFamily: 'Satoshi-Medium',
          letterSpacing: 0.2,
          marginTop: 3,
        },
        tabBarItemStyle: {
          paddingTop: 5,
          paddingBottom: 3,
        },
        tabBarIconStyle: {
          marginBottom: 0,
        },
        headerStyle: {
          backgroundColor: colors.bg.primary,
          borderBottomColor: colors.tabBar.border,
          borderBottomWidth: 1,
          shadowOpacity: 0,
          elevation: 0,
        },
        headerTintColor: colors.text.primary,
        headerTitleStyle: {
          fontFamily: 'Satoshi-Bold',
          fontSize: 18,
        },
      }}>
      <Tabs.Screen
        name="index"
        options={{
          title: 'Home',
          headerShown: false,
          tabBarIcon: ({ color }) => <House color={color} size={22} />,
        }}
      />
      <Tabs.Screen
        name="merchant-search"
        options={{
          title: 'Search',
          headerShown: false,
          tabBarIcon: ({ color }) => <MagnifyingGlass color={color} size={22} />,
        }}
      />
      <Tabs.Screen
        name="cards"
        options={{
          title: 'Cards',
          headerShown: false,
          tabBarIcon: ({ color }) => <Wallet color={color} size={22} />,
        }}
      />
      <Tabs.Screen
        name="milestones"
        options={{
          title: 'Milestones',
          headerShown: false,
          tabBarIcon: ({ color }) => <Trophy color={color} size={22} />,
        }}
      />
      <Tabs.Screen
        name="settings"
        options={{
          title: 'Settings',
          headerShown: false,
          tabBarIcon: ({ color }) => <GearSix color={color} size={22} />,
        }}
      />
      <Tabs.Screen
        name="parser-review"
        options={{
          title: 'Parser Review',
          href: null,
          headerShown: false,
        }}
      />
    </Tabs>
  );
}
