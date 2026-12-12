import { useState } from 'react';
import { RadioField, RadioGroup, type RadioGroupComponent, type RadioGroupProps, type RadioOption } from '@muxui/react';

// RadioGroup is generic over its value, so a caller's union of string literals reaches value, defaultValue and onChange
// without a cast. Only onChange's parameter or an explicit type argument picks the type: value and defaultValue never
// narrow it. Option values and RadioField values stay plain strings.
type Density = 'comfortable' | 'compact';
const densityOptions: RadioOption[] = [{ value: 'comfortable', label: 'Comfortable' }, { value: 'compact', label: 'Compact' }];

// An explicit type argument, which a state setter needs: its parameter is SetStateAction<Density>, not Density.
function Explicit() {
  const [density, setDensity] = useState<Density>('comfortable');
  return (
    <>
      <RadioGroup<Density> label="Density" options={densityOptions} value={density} onChange={setDensity} />
      <RadioGroup<Density> label="Density" defaultValue="compact" onChange={setDensity}>
        <RadioField.Root value="comfortable"><RadioField.Button>Comfortable</RadioField.Button></RadioField.Root>
        <RadioField.Root value="compact"><RadioField.Button>Compact</RadioField.Button></RadioField.Root>
      </RadioGroup>
    </>
  );
}
void Explicit;

// Inferred from a handler typed for the union.
function FromHandler() {
  const [density, setDensity] = useState<Density>('comfortable');
  const choose = (next: Density) => setDensity(next);
  return <RadioGroup label="Density" options={densityOptions} value={density} onChange={choose} />;
}
void FromHandler;

// A lone literal never narrows the type, so an inline handler sees string and may compare against any value.
const literalDefault = <RadioGroup aria-label="Density" defaultValue="compact" onChange={(next) => { const plain: string = next; if (next === 'comfortable') void plain; }} />;
void literalDefault;
const literalValue = <RadioGroup aria-label="Density" value="compact" onChange={(next) => { if (next === 'comfortable') void next; }} />;
void literalValue;

// A literal outside the union is refused, whether the union is explicit or inferred from the handler.
// @ts-expect-error 'spacious' is not a Density.
const wrongValue = <RadioGroup<Density> aria-label="Density" value="spacious" />;
void wrongValue;
// @ts-expect-error 'spacious' is not a Density.
const wrongDefault = <RadioGroup<Density> aria-label="Density" defaultValue="spacious" />;
void wrongDefault;
const chooseDensity = (next: Density) => { void next; };
// @ts-expect-error 'spacious' is not a Density, the type the handler picks.
const wrongInferred = <RadioGroup aria-label="Density" value="spacious" onChange={chooseDensity} />;
void wrongInferred;
function WrongSetter() {
  const [, setDensity] = useState<Density>('comfortable');
  // @ts-expect-error without a type argument the value is string, which a Density setter does not take.
  return <RadioGroup aria-label="Density" onChange={setDensity} />;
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
