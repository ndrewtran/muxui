import { useState } from 'react';
import { RadioField, RadioGroup, type RadioGroupComponent, type RadioGroupProps, type RadioOption } from '@muxui/react';

// RadioGroup is generic over its value, so a caller's union of string literals reaches value, defaultValue and onChange
// without a cast. Option values and RadioField values stay plain strings.
type Density = 'comfortable' | 'compact';
const densityOptions: RadioOption[] = [{ value: 'comfortable', label: 'Comfortable' }, { value: 'compact', label: 'Compact' }];

function Explicit() {
  const [density, setDensity] = useState<Density>('comfortable');
  return <RadioGroup<Density> label="Density" options={densityOptions} value={density} onChange={setDensity} />;
}
void Explicit;

// Inferred from value, so the state setter is accepted and the handler sees the union.
function FromValue() {
  const [density, setDensity] = useState<Density>('comfortable');
  return (
    <>
      <RadioGroup label="Density" options={densityOptions} value={density} onChange={setDensity} />
      <RadioGroup label="Density" options={densityOptions} value={density} onChange={(next) => { const chosen: Density = next; setDensity(chosen); }} />
    </>
  );
}
void FromValue;

// Inferred from defaultValue.
function FromDefault({ initial }: { initial: Density }) {
  return (
    <RadioGroup label="Density" defaultValue={initial} onChange={(next) => { const chosen: Density = next; void chosen; }}>
      <RadioField.Root value="comfortable"><RadioField.Button>Comfortable</RadioField.Button></RadioField.Root>
      <RadioField.Root value="compact"><RadioField.Button>Compact</RadioField.Button></RadioField.Root>
    </RadioGroup>
  );
}
void FromDefault;

// A lone literal defaultValue infers that literal, so an inline handler that compares against another value names the
// union or types its parameter as string.
// @ts-expect-error next is 'compact', which never equals 'comfortable'.
const literalDefault = <RadioGroup aria-label="Density" defaultValue="compact" onChange={(next) => { if (next === 'comfortable') void next; }} />;
void literalDefault;
const literalDefaultUnion = <RadioGroup<Density> aria-label="Density" defaultValue="compact" onChange={(next) => { if (next === 'comfortable') void next; }} />;
void literalDefaultUnion;
const literalDefaultString = <RadioGroup aria-label="Density" defaultValue="compact" onChange={(next: string) => { if (next === 'comfortable') void next; }} />;
void literalDefaultString;

// A literal outside the union is refused, in value, in defaultValue, and in the handler's parameter.
// @ts-expect-error 'spacious' is not a Density.
const wrongValue = <RadioGroup<Density> aria-label="Density" value="spacious" />;
void wrongValue;
// @ts-expect-error 'spacious' is not a Density.
const wrongDefault = <RadioGroup<Density> aria-label="Density" defaultValue="spacious" />;
void wrongDefault;
function WrongSetter() {
  const [, setDensity] = useState<Density>('comfortable');
  // @ts-expect-error a plain string value cannot reach a Density setter.
  return <RadioGroup aria-label="Density" value={'compact' as string} onChange={setDensity} />;
}
void WrongSetter;

// Plain string callers compile unchanged, and the props type defaults to string.
function Plain() {
  const [plan, setPlan] = useState('basic');
  const props: RadioGroupProps = { 'aria-label': 'Plan', value: plan, onChange: setPlan };
  return (
    <>
      <RadioGroup label="Plan" options={[{ value: 'basic' }, { value: 'pro' }]} value={plan} onChange={setPlan} />
      <RadioGroup {...props} />
    </>
  );
}
void Plain;
const narrowProps: RadioGroupProps<Density> = { 'aria-label': 'Density', value: 'compact', onChange: (next) => { const chosen: Density = next; void chosen; } };
void narrowProps;

// The exported call signature is RadioGroup's type.
const component: RadioGroupComponent = RadioGroup;
void component;
