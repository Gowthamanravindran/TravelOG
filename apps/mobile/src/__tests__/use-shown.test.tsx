import { render, screen } from '@testing-library/react-native';
import { NavigationContext } from 'expo-router/react-navigation';
import { Text } from 'react-native';

import { useShown } from '@/data/provider';

// Reading focus while a screen draws can give a stale answer, and React Navigation warns about it
// in development ("navigation.isFocused() was called while rendering the screen"). useShown reads
// it once the screen has drawn (Plan 102).

let drawing = false;
const askedWhileDrawing: boolean[] = [];

function fakeNavigation(focused: boolean) {
  return {
    isFocused: () => {
      askedWhileDrawing.push(drawing);
      return focused;
    },
    addListener: () => () => {},
  } as unknown as React.ContextType<typeof NavigationContext>;
}

function Probe() {
  drawing = true;
  const shown = useShown();
  drawing = false;
  return <Text>{shown ? 'shown' : 'hidden'}</Text>;
}

beforeEach(() => {
  askedWhileDrawing.length = 0;
});

it('does not ask whether the screen is in view while it draws', async () => {
  await render(
    <NavigationContext.Provider value={fakeNavigation(true)}>
      <Probe />
    </NavigationContext.Provider>,
  );
  expect(askedWhileDrawing).not.toContain(true);
});

it('still knows a screen out of view, once drawn', async () => {
  await render(
    <NavigationContext.Provider value={fakeNavigation(false)}>
      <Probe />
    </NavigationContext.Provider>,
  );
  expect(screen.getByText('hidden')).toBeTruthy();
});

it('outside navigation, the screen counts as in view', async () => {
  await render(<Probe />);
  expect(screen.getByText('shown')).toBeTruthy();
});
