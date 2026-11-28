import { render, screen } from '@testing-library/react-native';
import { StyleSheet } from 'react-native';

import { Globe } from '@/components/globe';

// While the globe starts, the night sky covers it (Plan 80). The sky used to stop where the
// drawer was said to begin; when the drawer then moved lower during start-up, the globe,
// already drawn, showed through the strip in between and went again (Plan 95).

jest.mock('@/lib/runtime', () => ({
  ...jest.requireActual('@/lib/runtime'),
  hasGlobe: () => true,
}));
jest.mock('@/ui/motion', () => ({
  ...jest.requireActual('@/ui/motion'),
  useMotionOk: () => false,
}));

const COVERED = 200;

/** The sky's place in the globe, added up from it to the globe's own view. */
function skyReach() {
  const sky = screen.getByTestId('star-warp');
  let node = sky.parent;
  let bottom = StyleSheet.flatten(sky.props.style)?.bottom ?? 0;
  while (node && node.props.testID !== 'globe-view') {
    const style = StyleSheet.flatten(node.props.style);
    if (style?.position === 'absolute') bottom += Number(style.bottom ?? 0);
    node = node.parent;
  }
  return bottom;
}

it('the sky reaches the bottom of the globe, under the drawer, whatever the drawer does', async () => {
  await render(<Globe bottomInset={COVERED} />);
  expect(skyReach()).toBe(0);
});

it('the stars still come from the middle of the part above the drawer', async () => {
  await render(<Globe bottomInset={COVERED} />);
  const stars = StyleSheet.flatten(screen.getByTestId('star-warp-stars').props.style);
  expect(stars.bottom).toBe(COVERED);
});
