import { View } from 'nsh';
import { TsxInspector } from './tsx-nodes';

export function PropsPane() {
  return (
    <View class="min-h-0 flex-1 px-(--space-5) pb-(--space-5)" testID="tsx-props">
      <TsxInspector />
    </View>
  );
}
