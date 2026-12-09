import Feather from '@expo/vector-icons/Feather';
import { Tabs } from 'expo-router';
import { StyleSheet } from 'react-native';

import { colors, fontFamily, sizes } from '@/theme';

export default function TabsLayout() {
  return (
    <Tabs
      screenOptions={{
        headerShown: false,
        tabBarActiveTintColor: colors.accent,
        tabBarInactiveTintColor: colors.textSecondary,
        tabBarStyle: styles.tabBar,
        tabBarLabelStyle: styles.tabLabel,
      }}
    >
      <Tabs.Screen
        name="worlds"
        options={{
          title: 'Worlds',
          tabBarIcon: ({ focused }) => (
            <Feather
              name="globe"
              size={sizes.iconMd}
              color={focused ? colors.accent : colors.textSecondary}
            />
          ),
        }}
      />
      <Tabs.Screen
        name="laboratory"
        options={{
          title: 'Laboratory',
          tabBarIcon: ({ focused }) => (
            <Feather
              name="thermometer"
              size={sizes.iconMd}
              color={focused ? colors.accent : colors.textSecondary}
            />
          ),
        }}
      />
      <Tabs.Screen
        name="catalog"
        options={{
          title: 'Catalog',
          tabBarIcon: ({ focused }) => (
            <Feather
              name="book-open"
              size={sizes.iconMd}
              color={focused ? colors.accent : colors.textSecondary}
            />
          ),
        }}
      />
      <Tabs.Screen
        name="settings"
        options={{
          title: 'Settings',
          tabBarIcon: ({ focused }) => (
            <Feather
              name="sliders"
              size={sizes.iconMd}
              color={focused ? colors.accent : colors.textSecondary}
            />
          ),
        }}
      />
    </Tabs>
  );
}

const styles = StyleSheet.create({
  tabBar: {
    backgroundColor: colors.surface,
    borderTopWidth: StyleSheet.hairlineWidth,
    borderTopColor: colors.border,
  },
  tabLabel: {
    fontFamily: fontFamily.medium,
    fontSize: 11,
    letterSpacing: 0.2,
  },
});
