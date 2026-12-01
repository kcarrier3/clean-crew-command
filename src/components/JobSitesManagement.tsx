import { useState, useEffect } from 'react';
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { Textarea } from '@/components/ui/textarea';
import { Badge } from '@/components/ui/badge';
import { Switch } from '@/components/ui/switch';
import { Tabs, TabsContent, TabsList, TabsTrigger } from '@/components/ui/tabs';
import { Dialog, DialogContent, DialogHeader, DialogTitle, DialogTrigger } from '@/components/ui/dialog';
import { AlertDialog, AlertDialogAction, AlertDialogCancel, AlertDialogContent, AlertDialogDescription, AlertDialogFooter, AlertDialogHeader, AlertDialogTitle, AlertDialogTrigger } from '@/components/ui/alert-dialog';
import { MapPin, Plus, Edit2, Building2, Users, Trash2, Phone, Mail, User, AlertTriangle, Calendar, DollarSign, FileText, Shield, Lock, Search, X } from 'lucide-react';
import { QRCodeDisplay } from './QRCodeDisplay';
import { supabase } from '@/integrations/supabase/client';
import { useToast } from '@/hooks/use-toast';
import { useAuth } from '@/hooks/useAuth';
import QualityControlDashboard from './QualityControlDashboard';
import JobBudgetingWidget from './JobBudgetingWidget';
import { AccountDetail } from './AccountDetail';
import OfficeLocationCard from './OfficeLocationCard';
import { SectionNavigation } from './layout/SectionNavigation';
import {
  DAY_LABELS, monthlyHoursFromNightly, monthlyHoursForSchedule, serviceDaysInMonth, describeFrequency, describeNightlyByDay,
} from '@/lib/serviceFrequency';
import { fetchProjectSov, saveProjectSov, type SovDraftLine } from '@/components/billing/sovApi';
import { JOB_SITE_COLUMNS } from '@/lib/jobSiteColumns';
import SupplyResponsibilityFields from '@/components/supply/SupplyResponsibilityFields';
import { fromSupplyFlag, toSupplyFlag, type SupplyFlag } from '@/lib/supplyDeliveries';
import { matchesAccountSearch } from '@/lib/accountSearch';
import {
  JobSiteSalesTaxFields, emptyJobSiteTax, jobSiteTaxFromRow, jobSiteTaxPayload, type JobSiteTaxForm,
} from '@/components/billing/JobSiteSalesTaxFields';

interface JobSite {
  id: string;
  name: string;
  address: string | null;
  client_name: string | null;
  contact_person?: string | null;
  contact_phone: string | null;
  contact_email: string | null;
  estimated_duration: string | null;
  budget_info: string | null;
  special_instructions: string | null;
  access_instructions: string | null;
  safety_requirements: string | null;
  supplies_cleaning_provided?: boolean | null;
  supplies_consumables_provided?: boolean | null;
  is_recurring_monthly: boolean;
  budgeted_hours: number | null;
  used_hours: number | null;
  remaining_hours: number | null;
  current_month_used_hours: number | null;
  current_month_year: string | null;
  nightly_hours?: number | null;
  nightly_hours_by_day?: number[] | null;
  service_days?: number[] | null;
  city?: string | null;
  state?: string | null;
  postal_code?: string | null;
  tax_jurisdiction?: string | null;
  job_cost_code?: string | null;
  location_code?: string | null;
  active: boolean;
  created_at: string;
  updated_at: string;
  progress_billing?: boolean | null;
  county?: string | null;
  county_needs_review?: boolean | null;
  county_source?: string | null;
  tax_exempt?: boolean | null;
  tax_exemption_reason?: string | null;
  tax_rate_id?: string | null;
  crm_company_id?: string | null;
}

interface FormData {
  name: string;
  address: string;
  city: string;
  state: string;
  postal_code: string;
  tax_jurisdiction: string;
  job_cost_code: string;
  location_code: string;
  client_name: string;
  contact_person: string;
  contact_phone: string;
  contact_email: string;
  estimated_duration: string;
  budget_info: string;
  special_instructions: string;
  access_instructions: string;
  safety_requirements: string;
  supplies_cleaning: SupplyFlag;
  supplies_consumables: SupplyFlag;
  is_recurring_monthly: boolean;
  budgeted_hours: string;
  nightly_hours: string;
  service_days: number[];
  /** Each service night has its own allowance (Sunday..Saturday boxes). */
  variable_nightly: boolean;
  nightly_by_day: string[];
  active: boolean;
  /** Project-only: phased job with named phases (one per line). */
  is_phased?: boolean;
  phase_names?: string;
  county: string;
  county_needs_review: boolean;
  county_source: string;
  tax_exempt: boolean;
  tax_exemption_reason: string;
  tax_rate_id: string;
  crm_company_id: string | null;
}

/** Split the phase textarea into trimmed phase names. */
const parsePhaseNames = (raw: string) =>
  raw.split('\n').map((s) => s.trim()).filter(Boolean);

type NightlyPatch = {
  nightly_hours?: string;
  service_days?: number[];
  variable_nightly?: boolean;
  nightly_by_day?: string[];
};

const EMPTY_BY_DAY = ['', '', '', '', '', '', ''];

/** Parse the 7 per-night boxes; blanks count as 0. */
const parseByDay = (raw: string[]) => raw.map((v) => {
  const n = parseFloat(v);
  return isNaN(n) || n < 0 ? 0 : n;
});

function NightlyAllowanceFields({
  idPrefix,
  nightlyHours,
  serviceDays,
  variable,
  byDay,
  fixedMonthly,
  onChange,
}: {
  idPrefix: string;
  nightlyHours: string;
  serviceDays: number[];
  variable: boolean;
  byDay: string[];
  /** Old fixed monthly figure on accounts that have no nightly allowance yet. */
  fixedMonthly?: number | null;
  onChange: (patch: NightlyPatch) => void;
}) {
  const nightly = parseFloat(nightlyHours);
  const nights = serviceDaysInMonth(serviceDays);
  const parsedByDay = parseByDay(byDay);
  const monthly = variable
    ? monthlyHoursForSchedule(null, parsedByDay, serviceDays)
    : monthlyHoursFromNightly(isNaN(nightly) ? null : nightly, serviceDays);

  const toggleDay = (day: number) => {
    onChange({
      service_days: serviceDays.includes(day)
        ? serviceDays.filter((d) => d !== day)
        : [...serviceDays, day].sort((a, b) => a - b),
    });
  };

  const toggleVariable = (on: boolean) => {
    if (on) {
      // Start every night at the flat allowance so nothing has to be retyped.
      const seed = !isNaN(nightly) && nightly > 0 ? String(nightly) : '';
      onChange({
        variable_nightly: true,
        nightly_by_day: byDay.some((v) => v !== '') ? byDay : EMPTY_BY_DAY.map(() => seed),
      });
    } else {
      onChange({ variable_nightly: false });
    }
  };

  const setNight = (day: number, value: string) => {
    const next = [...byDay];
    next[day] = value;
    onChange({ nightly_by_day: next });
  };

  return (
    <div className="space-y-3 rounded-md border p-3">
      <div>
        <Label>Service Frequency</Label>
        <div className="flex flex-wrap gap-1.5 mt-1.5">
          {DAY_LABELS.map((label, day) => (
            <Button
              key={day}
              type="button"
              size="sm"
              variant={serviceDays.includes(day) ? 'default' : 'outline'}
              className="h-8 px-3"
              onClick={() => toggleDay(day)}
            >
              {label}
            </Button>
          ))}
        </div>
        <p className="text-xs text-muted-foreground mt-1.5">{describeFrequency(serviceDays)}</p>
      </div>

      <div className="flex items-center justify-between gap-2">
        <div>
          <Label htmlFor={`${idPrefix}variable_nightly`}>Variable hours by night</Label>
          <p className="text-xs text-muted-foreground">Set different allowed hours for each service night.</p>
        </div>
        <Switch
          id={`${idPrefix}variable_nightly`}
          checked={variable}
          onCheckedChange={toggleVariable}
        />
      </div>

      {variable ? (
        serviceDays.length === 0 ? (
          <p className="text-xs text-muted-foreground">Pick the service days above, then enter hours for each night.</p>
        ) : (
          <div className="grid grid-cols-2 sm:grid-cols-4 gap-2">
            {serviceDays.map((day) => (
              <div key={day}>
                <Label htmlFor={`${idPrefix}night_${day}`} className="text-xs">{DAY_LABELS[day]} hours</Label>
                <Input
                  id={`${idPrefix}night_${day}`}
                  type="number"
                  min="0"
                  step="0.25"
                  inputMode="decimal"
                  value={byDay[day] ?? ''}
                  onChange={(e) => setNight(day, e.target.value)}
                  placeholder="0"
                />
              </div>
            ))}
          </div>
        )
      ) : (
        <div>
          <Label htmlFor={`${idPrefix}nightly_hours`}>Nightly Hour Allowance</Label>
          <Input
            id={`${idPrefix}nightly_hours`}
            type="number"
            min="0"
            step="0.25"
            value={nightlyHours}
            onChange={(e) => onChange({ nightly_hours: e.target.value })}
            placeholder="Hours allowed per night of service..."
          />
        </div>
      )}

      {monthly !== null ? (
        <div className="rounded-md bg-muted p-2 text-sm">
          <strong>{monthly} hrs</strong> monthly budget this month
          <span className="text-muted-foreground">
            {variable
              ? <> ({describeNightlyByDay(parsedByDay, serviceDays)} across {nights} service days).</>
              : <> ({nightly} hrs × {nights} service days).</>}
            {' '}Worked out again each month from the nights in that month.
          </span>
        </div>
      ) : fixedMonthly ? (
        <div className="rounded-md bg-muted p-2 text-sm">
          This account still uses a fixed <strong>{fixedMonthly} hrs</strong> per month.
          <span className="text-muted-foreground"> Pick the service days and enter a nightly allowance to replace it.</span>
        </div>
      ) : (
        <p className="text-xs text-muted-foreground">
          The monthly budget is worked out from the service days and nightly allowance.
        </p>
      )}
    </div>
  );
}

export default function JobSitesManagement() {
  const { toast } = useToast();
  const { isManager, canViewSov, isProjectCrewLead } = useAuth();
  const [jobSites, setJobSites] = useState<JobSite[]>([]);
  const [loading, setLoading] = useState(false);
  const [showInactive, setShowInactive] = useState(true);
  const [search, setSearch] = useState('');
  const [isCreateDialogOpen, setIsCreateDialogOpen] = useState(false);
  const [isEditDialogOpen, setIsEditDialogOpen] = useState(false);
  const [editingJobSite, setEditingJobSite] = useState<JobSite | null>(null);
  const [activeTab, setActiveTab] = useState('accounts');
  const [selectedJobSite, setSelectedJobSite] = useState<JobSite | null>(null);
  
  // Form state
  const [formData, setFormData] = useState<FormData>({
    name: '',
    address: '',
    city: '',
    state: '',
    postal_code: '',
    tax_jurisdiction: '',
    job_cost_code: '',
    location_code: '',
    client_name: '',
    contact_person: '',
    contact_phone: '',
    contact_email: '',
    estimated_duration: '',
    budget_info: '',
    special_instructions: '',
    access_instructions: '',
    safety_requirements: '',
    supplies_cleaning: 'unset',
    supplies_consumables: 'unset',
    is_recurring_monthly: false,
    budgeted_hours: '',
    nightly_hours: '',
    service_days: [],
    variable_nightly: false,
    nightly_by_day: EMPTY_BY_DAY,
    active: true,
    county: '',
    county_needs_review: false,
    county_source: '',
    tax_exempt: false,
    tax_exemption_reason: '',
    tax_rate_id: '',
    crm_company_id: null,
  });
  const [taxBaseline, setTaxBaseline] = useState<JobSiteTaxForm>(emptyJobSiteTax());
  const [sovFlat, setSovFlat] = useState(true);
  const [sovLines, setSovLines] = useState<SovDraftLine[]>([{ name: '', amount: '' }]);
  const [progressBilling, setProgressBilling] = useState(false);
  const [sovSiteIds, setSovSiteIds] = useState<Set<string>>(new Set());

  const salesTaxColumns = () => jobSiteTaxPayload({
    county: formData.county,
    county_needs_review: formData.county_needs_review,
    county_source: formData.county_source || null,
    tax_exempt: formData.tax_exempt,
    tax_exemption_reason: formData.tax_exemption_reason,
    tax_rate_id: formData.tax_rate_id,
    crm_company_id: formData.crm_company_id,
  }, taxBaseline);

  const salesTaxFields = (idPrefix: string) => (
    <JobSiteSalesTaxFields
      idPrefix={idPrefix}
      value={{
        county: formData.county,
        county_needs_review: formData.county_needs_review,
        county_source: formData.county_source || null,
        tax_exempt: formData.tax_exempt,
        tax_exemption_reason: formData.tax_exemption_reason,
        tax_rate_id: formData.tax_rate_id,
        crm_company_id: formData.crm_company_id,
      }}
      onChange={patch => setFormData(f => ({
        ...f,
        ...patch,
        county_source: patch.county_source ?? f.county_source,
      }))}
    />
  );

  useEffect(() => {
    fetchJobSites();
  }, []);

  const fetchJobSites = async () => {
    setLoading(true);
    try {
      const { data, error } = await supabase
        .from('job_sites')
        .select(JOB_SITE_COLUMNS)
        .eq('is_office', false)
        .order('name');

      if (error) throw error;
      setJobSites(data || []);
      if (canViewSov()) {
        const { data: lines } = await supabase.from('project_sov_lines').select('job_site_id');
        setSovSiteIds(new Set((lines ?? []).map(l => l.job_site_id)));
      }
    } catch (error) {
      console.error('Error fetching job sites:', error);
      toast({
        title: "Error",
        description: "Failed to fetch accounts",
        variant: "destructive"
      });
    } finally {
      setLoading(false);
    }
  };

  const handleCreate = async () => {
    if (!formData.name.trim()) {
      toast({
        title: "Validation Error",
        description: "Account name is required",
        variant: "destructive"
      });
      return;
    }

    // The tab the user is on decides the record type, not stale form state
    const createRecurring = activeTab !== 'projects';

    // Projects need a work city/state so punches report to the right municipality on payroll
    if (!createRecurring && (!formData.city.trim() || !formData.state.trim())) {
      toast({
        title: "Work location required",
        description: "Enter the project's city and state so payroll can report the correct municipality.",
        variant: "destructive"
      });
      return;
    }

    if (nightlyNeedsDays(createRecurring)) return;

    setLoading(true);
    try {
      const isProject = !createRecurring;
      const officeSov = canViewSov() && isProject && progressBilling
        ? (sovFlat ? sovLines.slice(0, 1) : sovLines).filter(l => l.name.trim())
        : [];
      const phaseNames = isProject && formData.is_phased && officeSov.length === 0
        ? parsePhaseNames(formData.phase_names || '')
        : [];

      const { data: created, error } = await supabase
        .from('job_sites')
        .insert({
          name: formData.name.trim(),
          address: formData.address.trim() || null,
          city: formData.city.trim() || null,
          state: formData.state.trim() || null,
          postal_code: formData.postal_code.trim() || null,
          tax_jurisdiction: formData.tax_jurisdiction.trim() || null,
          job_cost_code: formData.job_cost_code.trim() || null,
          location_code: formData.location_code.trim() || null,
          client_name: formData.client_name.trim() || null,
          contact_person: formData.contact_person.trim() || null,
          contact_phone: formData.contact_phone.trim() || null,
          contact_email: formData.contact_email.trim() || null,
          estimated_duration: formData.estimated_duration.trim() || null,
          budget_info: formData.budget_info.trim() || null,
          special_instructions: formData.special_instructions.trim() || null,
          access_instructions: formData.access_instructions.trim() || null,
          safety_requirements: formData.safety_requirements.trim() || null,
          supplies_cleaning_provided: fromSupplyFlag(formData.supplies_cleaning),
          supplies_consumables_provided: fromSupplyFlag(formData.supplies_consumables),
          is_recurring_monthly: createRecurring,
          budgeted_hours: budgetedHoursPayload(createRecurring, null),
          ...nightlyPayload(),
          service_days: formData.service_days,
          active: formData.active,
          is_phased: (isProject && !!formData.is_phased) || officeSov.length > 0,
          ...(canViewSov() ? { progress_billing: isProject && progressBilling } : {}),
          ...salesTaxColumns(),
        })
        .select('id')
        .single();

      if (error) throw error;

      if (created && phaseNames.length > 0) {
        const { error: phaseError } = await supabase.from('project_phases').insert(
          phaseNames.map((name, i) => ({ job_site_id: created.id, name, sequence: i + 1 }))
        );
        if (phaseError) throw phaseError;
      }
      if (created && officeSov.length > 0) {
        await saveProjectSov(created.id, officeSov);
      }

      toast({
        title: "Success",
        description: isProject && progressBilling && officeSov.length === 0
          ? "Project created. Schedule of values needed before checkpoints can be billed."
          : "Account created successfully"
      });

      // Reset form and close dialog
      resetForm();
      setIsCreateDialogOpen(false);
      
      // Refresh list
      fetchJobSites();
    } catch (error) {
      console.error('Error creating job site:', error);
      toast({
        title: "Error",
        description: "Failed to create account",
        variant: "destructive"
      });
    } finally {
      setLoading(false);
    }
  };

  const handleEdit = async () => {
    if (!editingJobSite || !formData.name.trim()) {
      toast({
        title: "Validation Error",
        description: "Account name is required",
        variant: "destructive"
      });
      return;
    }

    if (!formData.is_recurring_monthly && (!formData.city.trim() || !formData.state.trim())) {
      toast({
        title: "Work location required",
        description: "Enter the project's city and state so payroll can report the correct municipality.",
        variant: "destructive"
      });
      return;
    }

    if (nightlyNeedsDays(formData.is_recurring_monthly)) return;

    setLoading(true);
    try {
      const { error } = await supabase
        .from('job_sites')
        .update({
          name: formData.name.trim(),
          address: formData.address.trim() || null,
          city: formData.city.trim() || null,
          state: formData.state.trim() || null,
          postal_code: formData.postal_code.trim() || null,
          tax_jurisdiction: formData.tax_jurisdiction.trim() || null,
          job_cost_code: formData.job_cost_code.trim() || null,
          location_code: formData.location_code.trim() || null,
          client_name: formData.client_name.trim() || null,
          contact_person: formData.contact_person.trim() || null,
          contact_phone: formData.contact_phone.trim() || null,
          contact_email: formData.contact_email.trim() || null,
          estimated_duration: formData.estimated_duration.trim() || null,
          budget_info: formData.budget_info.trim() || null,
          special_instructions: formData.special_instructions.trim() || null,
          access_instructions: formData.access_instructions.trim() || null,
          safety_requirements: formData.safety_requirements.trim() || null,
          supplies_cleaning_provided: fromSupplyFlag(formData.supplies_cleaning),
          supplies_consumables_provided: fromSupplyFlag(formData.supplies_consumables),
          is_recurring_monthly: formData.is_recurring_monthly,
          budgeted_hours: budgetedHoursPayload(formData.is_recurring_monthly, editingJobSite),
          ...nightlyPayload(),
          service_days: formData.service_days,
          active: formData.active,
          ...salesTaxColumns(),
          ...(canViewSov() && !formData.is_recurring_monthly ? { progress_billing: progressBilling } : {}),
        })
        .eq('id', editingJobSite.id);

      if (error) throw error;

      const namedSov = (sovFlat ? sovLines.slice(0, 1) : sovLines).filter(l => l.name.trim());
      if (canViewSov() && progressBilling && !formData.is_recurring_monthly && namedSov.length) {
        await saveProjectSov(editingJobSite.id, namedSov);
      }
      const missingSov = canViewSov() && progressBilling && !formData.is_recurring_monthly
        && namedSov.length === 0 && !sovSiteIds.has(editingJobSite.id);

      toast({
        title: missingSov ? "Schedule of values needed" : "Success",
        description: missingSov
          ? "Progress billing is on, but this project has no schedule of values yet."
          : "Account updated successfully",
        variant: missingSov ? "destructive" : undefined,
      });

      // Reset form and close dialog
      resetForm();
      setIsEditDialogOpen(false);
      setEditingJobSite(null);
      
      // Refresh list
      fetchJobSites();
    } catch (error) {
      console.error('Error updating job site:', error);
      toast({
        title: "Error",
        description: "Failed to update account",
        variant: "destructive"
      });
    } finally {
      setLoading(false);
    }
  };

  const openEditDialog = (jobSite: JobSite) => {
    setEditingJobSite(jobSite);
    setFormData({
      name: jobSite.name,
      address: jobSite.address || '',
      city: jobSite.city || '',
      state: jobSite.state || '',
      postal_code: jobSite.postal_code || '',
      tax_jurisdiction: jobSite.tax_jurisdiction || '',
      job_cost_code: jobSite.job_cost_code || '',
      location_code: jobSite.location_code || '',
      client_name: jobSite.client_name || '',
      contact_person: jobSite.contact_person || '',
      contact_phone: jobSite.contact_phone || '',
      contact_email: jobSite.contact_email || '',
      estimated_duration: jobSite.estimated_duration || '',
      budget_info: jobSite.budget_info || '',
      special_instructions: jobSite.special_instructions || '',
      access_instructions: jobSite.access_instructions || '',
      safety_requirements: jobSite.safety_requirements || '',
      supplies_cleaning: toSupplyFlag(jobSite.supplies_cleaning_provided),
      supplies_consumables: toSupplyFlag(jobSite.supplies_consumables_provided),
      is_recurring_monthly: jobSite.is_recurring_monthly || false,
      budgeted_hours: jobSite.budgeted_hours ? jobSite.budgeted_hours.toString() : '',
      nightly_hours: jobSite.nightly_hours ? jobSite.nightly_hours.toString() : '',
      service_days: jobSite.service_days || [],
      variable_nightly: !!jobSite.nightly_hours_by_day,
      nightly_by_day: jobSite.nightly_hours_by_day
        ? jobSite.nightly_hours_by_day.map((h) => (h ? String(h) : ''))
        : EMPTY_BY_DAY,
      active: jobSite.active,
      ...(() => {
        const tax = jobSiteTaxFromRow(jobSite);
        setTaxBaseline(tax);
        return { ...tax, county_source: tax.county_source || '' };
      })(),
    });
    setProgressBilling(!!jobSite.progress_billing);
    if (canViewSov()) {
      fetchProjectSov(jobSite.id, true).then(rows => {
        setSovFlat(rows.length <= 1);
        setSovLines(rows.length
          ? rows.map(r => ({ phaseId: r.phaseId, name: r.name, amount: r.amount == null ? '' : String(r.amount) }))
          : [{ name: '', amount: '' }]);
      }).catch(() => setSovLines([{ name: '', amount: '' }]));
    }
    setIsEditDialogOpen(true);
  };

  /** Flat allowance or per-night allowance, never both. */
  const nightlyPayload = () => formData.variable_nightly
    ? { nightly_hours: null, nightly_hours_by_day: parseByDay(formData.nightly_by_day) }
    : { nightly_hours: formData.nightly_hours ? parseFloat(formData.nightly_hours) : null, nightly_hours_by_day: null };

  const hasNightlyAllowance = () => formData.variable_nightly
    ? parseByDay(formData.nightly_by_day).some((h) => h > 0)
    : parseFloat(formData.nightly_hours) > 0;

  /** Recurring accounts saved before nightly allowances keep their fixed monthly figure until one is entered. */
  const legacyMonthlyBudget = (site: JobSite | null) =>
    site && site.is_recurring_monthly && site.nightly_hours == null && !site.nightly_hours_by_day
      ? site.budgeted_hours
      : null;

  /** Projects use the typed total. Recurring accounts get their month from the nightly allowance (set by the database). */
  const budgetedHoursPayload = (recurring: boolean, site: JobSite | null) => {
    if (!recurring) return formData.budgeted_hours ? parseFloat(formData.budgeted_hours) : null;
    if (hasNightlyAllowance()) return null;
    return legacyMonthlyBudget(site);
  };

  /** A nightly allowance needs service nights to turn into monthly hours. */
  const nightlyNeedsDays = (recurring: boolean) => {
    if (recurring && hasNightlyAllowance() && formData.service_days.length === 0) {
      toast({
        title: 'Pick service days',
        description: 'Select the nights this account is serviced so the monthly hours can be worked out.',
        variant: 'destructive',
      });
      return true;
    }
    return false;
  };

  const resetForm = () => {
    setFormData({ 
      name: '', 
      address: '', 
      city: '',
      state: '',
      postal_code: '',
      tax_jurisdiction: '',
      job_cost_code: '',
      location_code: '',
      client_name: '', 
      contact_person: '',
      contact_phone: '',
      contact_email: '',
      estimated_duration: '',
      budget_info: '',
      special_instructions: '',
      access_instructions: '',
      safety_requirements: '',
      supplies_cleaning: 'unset',
      supplies_consumables: 'unset',
      is_recurring_monthly: false,
      budgeted_hours: '',
      nightly_hours: '',
      service_days: [],
      variable_nightly: false,
      nightly_by_day: EMPTY_BY_DAY,
      active: true,
      county: '',
      county_needs_review: false,
      county_source: '',
      tax_exempt: false,
      tax_exemption_reason: '',
      tax_rate_id: '',
      crm_company_id: null,
    });
    setTaxBaseline(emptyJobSiteTax());
    setProgressBilling(false);
    setSovFlat(true);
    setSovLines([{ name: '', amount: '' }]);
    setEditingJobSite(null);
  };

  const toggleJobSiteStatus = async (jobSite: JobSite) => {
    try {
      const { error } = await supabase
        .from('job_sites')
        .update({ active: !jobSite.active })
        .eq('id', jobSite.id);

      if (error) throw error;

      toast({
        title: "Success",
        description: `Account ${!jobSite.active ? 'activated' : 'deactivated'} successfully`
      });

      fetchJobSites();
    } catch (error) {
      console.error('Error updating job site status:', error);
      toast({
        title: "Error",
        description: "Failed to update account status",
        variant: "destructive"
      });
    }
  };

  const deleteJobSite = async (jobSite: JobSite) => {
    try {
      // First, check if the account is referenced by other records
      const [schedulesCheck, timeEntriesCheck, workOrdersCheck] = await Promise.all([
        supabase.from('employee_schedules').select('id').eq('job_site_id', jobSite.id).limit(1),
        supabase.from('time_entries').select('id').eq('job_site_id', jobSite.id).limit(1),
        supabase.from('work_orders').select('id').eq('job_site_id', jobSite.id).limit(1)
      ]);

      const hasSchedules = schedulesCheck.data && schedulesCheck.data.length > 0;
      const hasTimeEntries = timeEntriesCheck.data && timeEntriesCheck.data.length > 0;
      const hasWorkOrders = workOrdersCheck.data && workOrdersCheck.data.length > 0;

      if (hasSchedules || hasTimeEntries || hasWorkOrders) {
        const references = [];
        if (hasSchedules) references.push('employee schedules');
        if (hasTimeEntries) references.push('time entries');
        if (hasWorkOrders) references.push('work orders');
        
        toast({
          title: "Cannot Delete Account",
          description: `This account is still referenced by: ${references.join(', ')}. Please remove these references first or keep the account inactive.`,
          variant: "destructive"
        });
        return;
      }

      // If no references, proceed with deletion
      const { error } = await supabase
        .from('job_sites')
        .delete()
        .eq('id', jobSite.id);

      if (error) throw error;

      toast({
        title: "Success",
        description: "Account deleted successfully"
      });

      fetchJobSites();
    } catch (error) {
      console.error('Error deleting job site:', error);
      toast({
        title: "Error",
        description: "Failed to delete account. Please try again.",
        variant: "destructive"
      });
    }
  };

  const checkJobSiteReferences = async (jobSite: JobSite) => {
    try {
      const [schedulesResult, timeEntriesResult, workOrdersResult] = await Promise.all([
        supabase.from('employee_schedules').select('id, employees(first_name, last_name)').eq('job_site_id', jobSite.id),
        supabase.from('time_entries').select('id, employees(first_name, last_name), clock_in').eq('job_site_id', jobSite.id).limit(10),
        supabase.from('work_orders').select('id, title, status').eq('job_site_id', jobSite.id).limit(10)
      ]);

      const schedules = schedulesResult.data || [];
      const timeEntries = timeEntriesResult.data || [];
      const workOrders = workOrdersResult.data || [];

      if (schedules.length === 0 && timeEntries.length === 0 && workOrders.length === 0) {
        toast({
          title: "Ready to Delete",
          description: "This account has no references and can be safely deleted.",
        });
        return { canDelete: true, references: { schedules, timeEntries, workOrders } };
      } else {
        let message = "This account cannot be deleted because it has:\n";
        if (schedules.length > 0) message += `• ${schedules.length} employee schedule(s)\n`;
        if (timeEntries.length > 0) message += `• ${timeEntries.length} time entries\n`;
        if (workOrders.length > 0) message += `• ${workOrders.length} work order(s)\n`;
        message += "\nRemove these references first or keep the account inactive.";
        
        toast({
          title: "Cannot Delete",
          description: message,
          variant: "destructive"
        });
        return { canDelete: false, references: { schedules, timeEntries, workOrders } };
      }
    } catch (error) {
      console.error('Error checking references:', error);
      toast({
        title: "Error",
        description: "Failed to check account references",
        variant: "destructive"
      });
      return { canDelete: false, references: { schedules: [], timeEntries: [], workOrders: [] } };
    }
  };

  if (!isManager() && !canViewSov() && !isProjectCrewLead()) {
    return (
      <Card>
        <CardContent className="p-8">
          <p className="text-muted-foreground text-center">Access denied. Manager privileges required.</p>
        </CardContent>
      </Card>
    );
  }

  const isProjectsTab = activeTab === 'projects';
  const tabSites = jobSites.filter(site =>
    isProjectsTab ? !site.is_recurring_monthly : !!site.is_recurring_monthly
  );
  const searchActive = search.trim().length > 0;
  const searchedSites = tabSites.filter(site => matchesAccountSearch(search, site));
  const activeJobSites = searchedSites.filter(site => site.active);
  const inactiveJobSites = searchedSites.filter(site => !site.active);
  const isProjectForm = !formData.is_recurring_monthly;
  const entityLabel = isProjectsTab ? 'Project' : 'Account';

  // Show account detail view if a job site is selected
  if (selectedJobSite) {
    return (
      <AccountDetail
        jobSite={selectedJobSite}
        onBack={() => setSelectedJobSite(null)}
      />
    );
  }

  return (
    <div className="space-y-6">
      <div className="flex flex-col sm:flex-row justify-between items-start sm:items-center gap-4">
        <div>
          <h2 className="text-2xl font-bold">{isProjectsTab ? 'Project Management' : 'Account Management'}</h2>
          <p className="hidden md:block text-muted-foreground">
            {isProjectsTab
              ? 'Manage one-time projects, site contacts, and budgeted hours'
              : "Manage your company's recurring accounts, locations, and quality control"}
          </p>
        </div>
      </div>

      <Tabs value={activeTab} onValueChange={setActiveTab} className="w-full">
        <SectionNavigation label="Accounts" value={activeTab} onValueChange={setActiveTab} options={[
          { value: 'accounts', label: 'Accounts' }, { value: 'projects', label: 'Projects' },
          { value: 'quality', label: 'Quality Control' },
        ]}>
        <TabsList className="grid w-full grid-cols-2 h-auto gap-1 md:inline-grid md:grid-flow-col md:w-auto">
          <TabsTrigger value="accounts">Account Management</TabsTrigger>
          <TabsTrigger value="projects">Project Management</TabsTrigger>
          <TabsTrigger value="quality">Quality Control</TabsTrigger>
        </TabsList>
        </SectionNavigation>

        <TabsContent value={activeTab === 'quality' ? '__none' : activeTab} className="mt-6 space-y-6">
          {!isProjectsTab && <OfficeLocationCard />}
          <div className="flex flex-wrap items-center justify-between gap-4">
            <div className="relative w-full sm:w-80">
              <Search className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-muted-foreground" />
              <Input
                value={search}
                onChange={(e) => setSearch(e.target.value)}
                placeholder={`Search ${entityLabel.toLowerCase()}s...`}
                title="Search by name, customer, address, city, contact, phone, email, or code"
                aria-label={`Search ${entityLabel.toLowerCase()}s`}
                className="pl-9 pr-8"
              />
              {searchActive && (
                <button
                  type="button"
                  onClick={() => setSearch('')}
                  aria-label="Clear search"
                  className="absolute right-2 top-1/2 -translate-y-1/2 rounded p-1 text-muted-foreground hover:text-foreground"
                >
                  <X className="h-4 w-4" />
                </button>
              )}
            </div>
            <div className="flex items-center space-x-2">
              <Switch
                id="show-inactive"
                checked={showInactive}
                onCheckedChange={setShowInactive}
              />
              <Label htmlFor="show-inactive" className="text-sm">Show inactive {entityLabel.toLowerCase()}s</Label>
            </div>
            
            <Dialog open={isCreateDialogOpen} onOpenChange={(open) => {
              setIsCreateDialogOpen(open);
              if (open) {
                setFormData(prev => ({ ...prev, is_recurring_monthly: !isProjectsTab }));
              } else {
                resetForm();
              }
            }}>
              <DialogTrigger asChild>
                <Button>
                  <Plus className="h-4 w-4 mr-2" />
                  Add {entityLabel}
                </Button>
              </DialogTrigger>
              <DialogContent className="sm:max-w-2xl max-h-[85vh] overflow-y-auto">
                <DialogHeader>
                  <DialogTitle>Create New {entityLabel}</DialogTitle>
                </DialogHeader>
                <div className="space-y-4">
                  <div>
                    <Label htmlFor="name">{isProjectForm ? 'Project Name *' : 'Account Name *'}</Label>
                    <Input
                      id="name"
                      value={formData.name}
                      onChange={(e) => setFormData({ ...formData, name: e.target.value })}
                      placeholder={isProjectForm ? 'Enter project name...' : 'Enter account name...'}
                    />
                  </div>
                  
                  <div className="grid grid-cols-2 gap-4">
                    <div>
                      <Label htmlFor="client_name">Customer Name</Label>
                      <Input
                        id="client_name"
                        value={formData.client_name}
                        onChange={(e) => setFormData({ ...formData, client_name: e.target.value })}
                        placeholder="Enter customer name..."
                      />
                    </div>
                    {isProjectForm && (
                      <div>
                        <Label htmlFor="budgeted_hours">Budgeted Hours</Label>
                        <Input
                          id="budgeted_hours"
                          type="number"
                          min="0"
                          step="0.25"
                          value={formData.budgeted_hours}
                          onChange={(e) => setFormData({ ...formData, budgeted_hours: e.target.value })}
                          placeholder="Total hours for the job..."
                        />
                        <p className="text-xs text-muted-foreground mt-1">
                          Total hours for this one-time project. Only changes with a change order.
                        </p>
                      </div>
                    )}
                  </div>

                  {!isProjectForm && (
                    <NightlyAllowanceFields
                      idPrefix=""
                      nightlyHours={formData.nightly_hours}
                      serviceDays={formData.service_days}
                      variable={formData.variable_nightly}
                      byDay={formData.nightly_by_day}
                      onChange={(patch) => setFormData({ ...formData, ...patch })}
                    />
                  )}

                  {isProjectForm && (
                    <div className="rounded-md border p-3 space-y-3">
                      <div className="flex items-center justify-between gap-2">
                        <div>
                          <Label htmlFor="is_phased">Phased project</Label>
                          <p className="text-xs text-muted-foreground">
                            Track completion by phase so billing can go out as each phase finishes.
                          </p>
                        </div>
                        <Switch
                          id="is_phased"
                          checked={!!formData.is_phased}
                          onCheckedChange={(checked) => setFormData({ ...formData, is_phased: checked })}
                        />
                      </div>
                      {canViewSov() && (
                        <label className="flex items-start gap-2 text-sm border-t pt-3">
                          <input
                            type="checkbox"
                            className="mt-1"
                            checked={progressBilling}
                            onChange={e => setProgressBilling(e.target.checked)}
                          />
                          <span>
                            Progress billing
                            <span className="block text-xs text-muted-foreground">
                              Checking this asks for a schedule of values. Completing a checkpoint then sends that amount to Ready to Bill.
                            </span>
                          </span>
                        </label>
                      )}
                      {canViewSov() && progressBilling && (
                        <div className="space-y-2 border-t pt-3">
                          <div className="flex items-center justify-between gap-2">
                            <div>
                              <Label htmlFor="sov_flat">Schedule of values</Label>
                              <p className="text-xs text-muted-foreground">
                                Flat price for a small job, or a dollar amount for each phase. Only the office sees these amounts.
                              </p>
                            </div>
                            <div className="flex items-center gap-2 text-xs">
                              <Switch id="sov_flat" checked={sovFlat} onCheckedChange={setSovFlat} />
                              Flat price
                            </div>
                          </div>
                          {(sovFlat ? sovLines.slice(0, 1) : sovLines).map((line, i) => (
                            <div key={i} className="grid grid-cols-[1fr_8rem] gap-2">
                              <Input placeholder={sovFlat ? 'Checkpoint name' : 'Phase name'} value={line.name}
                                     onChange={e => setSovLines(rows => rows.map((r, idx) => idx === i ? { ...r, name: e.target.value } : r))} />
                              <Input type="number" min="0" step="0.01" placeholder="Amount" value={line.amount}
                                     onChange={e => setSovLines(rows => rows.map((r, idx) => idx === i ? { ...r, amount: e.target.value } : r))} />
                            </div>
                          ))}
                          {!sovFlat && (
                            <Button type="button" size="sm" variant="outline"
                                    onClick={() => setSovLines(rows => [...rows, { name: '', amount: '' }])}>
                              Add phase
                            </Button>
                          )}
                        </div>
                      )}
                      {formData.is_phased && !canViewSov() && (
                        <div>
                          <Label htmlFor="phase_names">Phases (one per line)</Label>
                          <Textarea
                            id="phase_names"
                            value={formData.phase_names || ''}
                            onChange={(e) => setFormData({ ...formData, phase_names: e.target.value })}
                            placeholder={'Phase 1 — Rough clean\nPhase 2 — Final clean'}
                            className="min-h-[80px]"
                          />
                        </div>
                      )}
                    </div>
                  )}

                  <p className="text-xs text-muted-foreground">
                    {isProjectForm
                      ? 'Project (one-time): billed once with a fixed hour budget that only changes with a change order.'
                      : 'Recurring account: billed the same amount each month with the same monthly hours.'}
                  </p>

                  <div>
                    <Label htmlFor="address">{isProjectForm ? 'Site Address' : 'Address'}</Label>
                    <Textarea
                      id="address"
                      value={formData.address}
                      onChange={(e) => setFormData({ ...formData, address: e.target.value })}
                      placeholder={isProjectForm ? 'Enter site address...' : 'Enter account address...'}
                      className="min-h-[80px]"
                    />
                  </div>

                  {/* Payroll & tax location — used by the ADP payroll export */}
                  <div className="space-y-4">
                    <Label className="font-semibold">Payroll &amp; Tax Location</Label>
                    <p className="text-xs text-muted-foreground">
                      {isProjectForm
                        ? 'Required for projects: every punch at this site is stamped with this city/state so payroll auto-populates the work municipality.'
                        : 'Used on the ADP payroll export so hours worked here report to the right municipality and job cost code.'}
                    </p>
                    <div className="grid grid-cols-1 md:grid-cols-3 gap-4 pl-6">
                      <div>
                        <Label htmlFor="city">City {isProjectForm && <span className="text-destructive">*</span>}</Label>
                        <Input id="city" value={formData.city} onChange={(e) => setFormData({ ...formData, city: e.target.value })} />
                      </div>
                      <div>
                        <Label htmlFor="state">State {isProjectForm && <span className="text-destructive">*</span>}</Label>
                        <Input id="state" value={formData.state} onChange={(e) => setFormData({ ...formData, state: e.target.value })} />
                      </div>
                      <div>
                        <Label htmlFor="postal_code">ZIP</Label>
                        <Input id="postal_code" value={formData.postal_code} onChange={(e) => setFormData({ ...formData, postal_code: e.target.value })} />
                      </div>
                      <div>
                        <Label htmlFor="tax_jurisdiction">Tax jurisdiction</Label>
                        <Input id="tax_jurisdiction" placeholder="Defaults to city" value={formData.tax_jurisdiction} onChange={(e) => setFormData({ ...formData, tax_jurisdiction: e.target.value })} />
                      </div>
                      <div>
                        <Label htmlFor="job_cost_code">Job cost code</Label>
                        <Input id="job_cost_code" value={formData.job_cost_code} onChange={(e) => setFormData({ ...formData, job_cost_code: e.target.value })} />
                      </div>
                      <div>
                        <Label htmlFor="location_code">Location code</Label>
                        <Input id="location_code" value={formData.location_code} onChange={(e) => setFormData({ ...formData, location_code: e.target.value })} />
                      </div>
                    </div>
                  </div>

                  {salesTaxFields('create')}

                  {/* Contact Information Section */}
                  <div className="space-y-4">
                    <div className="flex items-center gap-2">
                      <Phone className="h-4 w-4" />
                      <Label className="font-semibold">{isProjectForm ? 'Site Contact' : 'Contact Information'}</Label>
                    </div>
                    <div className="grid grid-cols-1 md:grid-cols-2 gap-4 pl-6">
                      <div>
                        <Label htmlFor="contact_person">{isProjectForm ? 'Site Contact Name' : 'Contact Name'}</Label>
                        <Input
                          id="contact_person"
                          value={formData.contact_person}
                          onChange={(e) => setFormData({ ...formData, contact_person: e.target.value })}
                          placeholder="Contact name..."
                        />
                      </div>
                      <div>
                        <Label htmlFor="contact_phone">{isProjectForm ? 'Site Contact Phone' : 'Phone'}</Label>
                        <Input
                          id="contact_phone"
                          value={formData.contact_phone}
                          onChange={(e) => setFormData({ ...formData, contact_phone: e.target.value })}
                          placeholder="Phone number..."
                        />
                      </div>
                      {!isProjectForm && (
                      <div className="md:col-span-2">
                        <Label htmlFor="contact_email">Email</Label>
                        <Input
                          id="contact_email"
                          type="email"
                          value={formData.contact_email}
                          onChange={(e) => setFormData({ ...formData, contact_email: e.target.value })}
                          placeholder="Contact email..."
                        />
                      </div>
                      )}
                    </div>
                  </div>


                  {/* Instructions & Safety Section */}
                  {!isProjectForm && (
                  <div className="space-y-4">
                    <div className="flex items-center gap-2">
                      <FileText className="h-4 w-4" />
                      <Label className="font-semibold">Instructions & Safety</Label>
                    </div>
                    <div className="grid grid-cols-1 gap-4 pl-6">
                      <div>
                        <Label htmlFor="special_instructions">Special Instructions</Label>
                        <Textarea
                          id="special_instructions"
                          value={formData.special_instructions}
                          onChange={(e) => setFormData({ ...formData, special_instructions: e.target.value })}
                          placeholder="General instructions and requirements..."
                          className="min-h-[60px]"
                        />
                      </div>
                      <div>
                        <div className="flex items-center gap-2">
                          <Lock className="h-3 w-3" />
                          <Label htmlFor="access_instructions">Access Instructions (Secure)</Label>
                        </div>
                        <Textarea
                          id="access_instructions"
                          value={formData.access_instructions}
                          onChange={(e) => setFormData({ ...formData, access_instructions: e.target.value })}
                          placeholder="Alarm codes, gate codes, keys, etc... (visible only to scheduled employees, floaters, and managers)"
                          className="min-h-[60px]"
                        />
                        <p className="text-xs text-muted-foreground mt-1">
                          Only visible to managers, floaters, and employees scheduled at this location
                        </p>
                      </div>
                      <div>
                        <Label htmlFor="safety_requirements">Safety Requirements</Label>
                        <Textarea
                          id="safety_requirements"
                          value={formData.safety_requirements}
                          onChange={(e) => setFormData({ ...formData, safety_requirements: e.target.value })}
                          placeholder="PPE requirements, safety protocols, etc..."
                          className="min-h-[60px]"
                        />
                      </div>
                      <SupplyResponsibilityFields
                        cleaning={formData.supplies_cleaning}
                        consumables={formData.supplies_consumables}
                        onChange={(v) => setFormData({ ...formData, ...v })}
                      />
                    </div>
                  </div>
                  )}
                  
                  <div className="flex gap-2 pt-4">
                    <Button 
                      onClick={handleCreate} 
                      disabled={loading || !formData.name.trim()}
                      className="flex-1"
                    >
                      {loading ? "Creating..." : `Create ${entityLabel}`}
                    </Button>
                    <Button 
                      variant="outline" 
                      onClick={() => setIsCreateDialogOpen(false)}
                    >
                      Cancel
                    </Button>
                  </div>
                </div>
              </DialogContent>
            </Dialog>

            {/* Edit Dialog */}
            <Dialog open={isEditDialogOpen} onOpenChange={(open) => {
              setIsEditDialogOpen(open);
              if (!open) resetForm();
            }}>
              <DialogContent className="sm:max-w-2xl max-h-[85vh] overflow-y-auto">
                <DialogHeader>
                  <DialogTitle>Edit {isProjectForm ? 'Project' : 'Account'}</DialogTitle>
                </DialogHeader>
                <div className="space-y-4">
                  {isProjectForm && canViewSov() && (
                    <div className="rounded-md border p-3 space-y-3">
                      <label className="flex items-start gap-2 text-sm">
                        <input type="checkbox" className="mt-1" checked={progressBilling}
                               onChange={e => setProgressBilling(e.target.checked)} />
                        <span>
                          Progress billing
                          <span className="block text-xs text-muted-foreground">
                            Turn this on to enter a schedule of values. Checkpoints then bill as they are completed.
                          </span>
                        </span>
                      </label>
                      {progressBilling && !sovLines.some(l => l.name.trim()) && (
                        <p className="text-sm text-amber-800">Schedule of values needed.</p>
                      )}
                      {progressBilling && (sovFlat ? sovLines.slice(0, 1) : sovLines).map((line, i) => (
                        <div key={line.phaseId ?? i} className="grid grid-cols-[1fr_8rem] gap-2">
                          <Input placeholder={sovFlat ? 'Checkpoint name' : 'Phase name'} value={line.name}
                                 onChange={e => setSovLines(rows => rows.map((r, idx) => idx === i ? { ...r, name: e.target.value } : r))} />
                          <Input type="number" min="0" step="0.01" placeholder="Amount" value={line.amount}
                                 onChange={e => setSovLines(rows => rows.map((r, idx) => idx === i ? { ...r, amount: e.target.value } : r))} />
                        </div>
                      ))}
                      {progressBilling && (
                        <div className="flex items-center justify-between">
                          <label className="flex items-center gap-2 text-xs">
                            <Switch checked={sovFlat} onCheckedChange={setSovFlat} /> Flat price
                          </label>
                          {!sovFlat && (
                            <Button type="button" size="sm" variant="outline"
                                    onClick={() => setSovLines(rows => [...rows, { name: '', amount: '' }])}>
                              Add phase
                            </Button>
                          )}
                        </div>
                      )}
                    </div>
                  )}
                  <div>
                    <Label htmlFor="edit_name">{isProjectForm ? 'Project Name *' : 'Account Name *'}</Label>
                    <Input
                      id="edit_name"
                      value={formData.name}
                      onChange={(e) => setFormData({ ...formData, name: e.target.value })}
                      placeholder={isProjectForm ? 'Enter project name...' : 'Enter account name...'}
                    />
                  </div>
                  
                  <div className="grid grid-cols-2 gap-4">
                    <div>
                      <Label htmlFor="edit_client_name">Customer Name</Label>
                      <Input
                        id="edit_client_name"
                        value={formData.client_name}
                        onChange={(e) => setFormData({ ...formData, client_name: e.target.value })}
                        placeholder="Enter customer name..."
                      />
                    </div>
                    {!formData.is_recurring_monthly && (
                      <div>
                        <Label htmlFor="edit_budgeted_hours">Budgeted Hours</Label>
                        <Input
                          id="edit_budgeted_hours"
                          type="number"
                          min="0"
                          step="0.25"
                          value={formData.budgeted_hours}
                          onChange={(e) => setFormData({ ...formData, budgeted_hours: e.target.value })}
                          placeholder="Total hours for the job..."
                        />
                        <p className="text-xs text-muted-foreground mt-1">
                          Total hours for this one-time project. Only changes with a change order.
                        </p>
                      </div>
                    )}
                  </div>

                  {formData.is_recurring_monthly && (
                    <NightlyAllowanceFields
                      idPrefix="edit_"
                      nightlyHours={formData.nightly_hours}
                      serviceDays={formData.service_days}
                      variable={formData.variable_nightly}
                      byDay={formData.nightly_by_day}
                      fixedMonthly={legacyMonthlyBudget(editingJobSite)}
                      onChange={(patch) => setFormData({ ...formData, ...patch })}
                    />
                  )}

                  <div>
                    <div className="flex items-center space-x-2">
                      <Switch
                        id="edit_is_recurring_monthly"
                        checked={formData.is_recurring_monthly}
                        onCheckedChange={(checked) => setFormData({ ...formData, is_recurring_monthly: checked })}
                      />
                      <Label htmlFor="edit_is_recurring_monthly">
                        Job type: {formData.is_recurring_monthly ? 'Recurring (monthly janitorial)' : 'Project (one-time)'}
                      </Label>
                    </div>
                    <p className="text-xs text-muted-foreground mt-1">
                      Projects bill once with a fixed hour budget. Recurring accounts bill the same amount each month, and their monthly hours come from the nightly allowance. Changing this moves the record between the Project and Account tabs.
                    </p>
                  </div>
                  
                  <div>
                    <Label htmlFor="edit_address">{isProjectForm ? 'Site Address' : 'Address'}</Label>
                    <Textarea
                      id="edit_address"
                      value={formData.address}
                      onChange={(e) => setFormData({ ...formData, address: e.target.value })}
                      placeholder={isProjectForm ? 'Enter site address...' : 'Enter account address...'}
                      className="min-h-[80px]"
                    />
                  </div>

                  {/* Payroll & tax location — used by the ADP payroll export */}
                  <div className="space-y-4">
                    <Label className="font-semibold">Payroll &amp; Tax Location</Label>
                    <p className="text-xs text-muted-foreground">
                      {isProjectForm
                        ? 'Required for projects: every punch at this site is stamped with this city/state so payroll auto-populates the work municipality.'
                        : 'Used on the ADP payroll export so hours worked here report to the right municipality and job cost code.'}
                    </p>
                    <div className="grid grid-cols-1 md:grid-cols-3 gap-4 pl-6">
                      <div>
                        <Label htmlFor="edit_city">City {isProjectForm && <span className="text-destructive">*</span>}</Label>
                        <Input id="edit_city" value={formData.city} onChange={(e) => setFormData({ ...formData, city: e.target.value })} />
                      </div>
                      <div>
                        <Label htmlFor="edit_state">State {isProjectForm && <span className="text-destructive">*</span>}</Label>
                        <Input id="edit_state" value={formData.state} onChange={(e) => setFormData({ ...formData, state: e.target.value })} />
                      </div>
                      <div>
                        <Label htmlFor="edit_postal_code">ZIP</Label>
                        <Input id="edit_postal_code" value={formData.postal_code} onChange={(e) => setFormData({ ...formData, postal_code: e.target.value })} />
                      </div>
                      <div>
                        <Label htmlFor="edit_tax_jurisdiction">Tax jurisdiction</Label>
                        <Input id="edit_tax_jurisdiction" placeholder="Defaults to city" value={formData.tax_jurisdiction} onChange={(e) => setFormData({ ...formData, tax_jurisdiction: e.target.value })} />
                      </div>
                      <div>
                        <Label htmlFor="edit_job_cost_code">Job cost code</Label>
                        <Input id="edit_job_cost_code" value={formData.job_cost_code} onChange={(e) => setFormData({ ...formData, job_cost_code: e.target.value })} />
                      </div>
                      <div>
                        <Label htmlFor="edit_location_code">Location code</Label>
                        <Input id="edit_location_code" value={formData.location_code} onChange={(e) => setFormData({ ...formData, location_code: e.target.value })} />
                      </div>
                    </div>
                  </div>

                  {salesTaxFields('edit')}

                  {/* Contact Information Section */}
                  <div className="space-y-4">
                    <div className="flex items-center gap-2">
                      <Phone className="h-4 w-4" />
                      <Label className="font-semibold">{isProjectForm ? 'Site Contact' : 'Contact Information'}</Label>
                    </div>
                    <div className="grid grid-cols-1 md:grid-cols-2 gap-4 pl-6">
                      <div>
                        <Label htmlFor="edit_contact_person">{isProjectForm ? 'Site Contact Name' : 'Contact Name'}</Label>
                        <Input
                          id="edit_contact_person"
                          value={formData.contact_person}
                          onChange={(e) => setFormData({ ...formData, contact_person: e.target.value })}
                          placeholder="Contact name..."
                        />
                      </div>
                      <div>
                        <Label htmlFor="edit_contact_phone">{isProjectForm ? 'Site Contact Phone' : 'Phone'}</Label>
                        <Input
                          id="edit_contact_phone"
                          value={formData.contact_phone}
                          onChange={(e) => setFormData({ ...formData, contact_phone: e.target.value })}
                          placeholder="Phone number..."
                        />
                      </div>
                      {!isProjectForm && (
                      <div className="md:col-span-2">
                        <Label htmlFor="edit_contact_email">Email</Label>
                        <Input
                          id="edit_contact_email"
                          type="email"
                          value={formData.contact_email}
                          onChange={(e) => setFormData({ ...formData, contact_email: e.target.value })}
                          placeholder="Contact email..."
                        />
                      </div>
                      )}
                    </div>
                  </div>


                  {/* Instructions & Safety Section */}
                  {!isProjectForm && (
                  <div className="space-y-4">
                    <div className="flex items-center gap-2">
                      <FileText className="h-4 w-4" />
                      <Label className="font-semibold">Instructions & Safety</Label>
                    </div>
                    <div className="grid grid-cols-1 gap-4 pl-6">
                      <div>
                        <Label htmlFor="edit_special_instructions">Special Instructions</Label>
                        <Textarea
                          id="edit_special_instructions"
                          value={formData.special_instructions}
                          onChange={(e) => setFormData({ ...formData, special_instructions: e.target.value })}
                          placeholder="General instructions and requirements..."
                          className="min-h-[60px]"
                        />
                      </div>
                      <div>
                        <div className="flex items-center gap-2">
                          <Lock className="h-3 w-3" />
                          <Label htmlFor="edit_access_instructions">Access Instructions (Secure)</Label>
                        </div>
                        <Textarea
                          id="edit_access_instructions"
                          value={formData.access_instructions}
                          onChange={(e) => setFormData({ ...formData, access_instructions: e.target.value })}
                          placeholder="Alarm codes, gate codes, keys, etc... (visible only to scheduled employees, floaters, and managers)"
                          className="min-h-[60px]"
                        />
                        <p className="text-xs text-muted-foreground mt-1">
                          Only visible to managers, floaters, and employees scheduled at this location
                        </p>
                      </div>
                      <div>
                        <Label htmlFor="edit_safety_requirements">Safety Requirements</Label>
                        <Textarea
                          id="edit_safety_requirements"
                          value={formData.safety_requirements}
                          onChange={(e) => setFormData({ ...formData, safety_requirements: e.target.value })}
                          placeholder="PPE requirements, safety protocols, etc..."
                          className="min-h-[60px]"
                        />
                      </div>
                      <SupplyResponsibilityFields
                        cleaning={formData.supplies_cleaning}
                        consumables={formData.supplies_consumables}
                        onChange={(v) => setFormData({ ...formData, ...v })}
                      />
                    </div>
                  </div>
                  )}
                  
                  <div className="flex gap-2 pt-4">
                    <Button 
                      onClick={handleEdit} 
                      disabled={loading || !formData.name.trim()}
                      className="flex-1"
                    >
                      {loading ? "Saving..." : "Save Changes"}
                    </Button>
                    <Button 
                      variant="outline" 
                      onClick={() => setIsEditDialogOpen(false)}
                    >
                      Cancel
                    </Button>
                  </div>
                </div>
              </DialogContent>
            </Dialog>
          </div>

          {/* Job Sites List */}
          <div className="space-y-4">
            {loading ? (
              <div className="text-center py-8">
                <div className="animate-spin rounded-full h-8 w-8 border-b-2 border-primary mx-auto"></div>
                <p className="text-muted-foreground mt-2">Loading accounts...</p>
              </div>
            ) : (
              <>
                {/* Active Job Sites */}
                <div className="space-y-4">
                  <h3 className="text-lg font-semibold flex items-center gap-2">
                    <Building2 className="h-5 w-5" />
                    Active {entityLabel}s ({activeJobSites.length})
                  </h3>
                  {activeJobSites.length === 0 ? (
                    <Card>
                      <CardContent className="p-8 text-center">
                        <Building2 className="h-12 w-12 text-muted-foreground mx-auto mb-4" />
                        {searchActive ? (
                          <>
                            <p className="text-muted-foreground">No {entityLabel.toLowerCase()}s match "{search.trim()}"</p>
                            <p className="text-sm text-muted-foreground mt-1">Try a name, customer, city, contact, or code instead</p>
                          </>
                        ) : (
                          <>
                            <p className="text-muted-foreground">No active {entityLabel.toLowerCase()}s found</p>
                            <p className="text-sm text-muted-foreground mt-1">Create your first {entityLabel.toLowerCase()} to get started</p>
                          </>
                        )}
                      </CardContent>
                    </Card>
                  ) : (
                    <div className="grid gap-3 md:gap-4">
                      {activeJobSites.map((jobSite) => (
                        <Card key={jobSite.id} className="hover:shadow-md transition-shadow cursor-pointer active:bg-muted/40" onClick={() => setSelectedJobSite(jobSite)}>
                          <CardContent className="p-4 md:p-6">
                            <div className="flex flex-col md:flex-row md:items-start md:justify-between gap-3 md:gap-2">
                              <div className="flex-1 min-w-0">
                                <div className="space-y-2 mb-3">
                                  <h3 className="text-base md:text-lg font-semibold leading-snug break-words">{jobSite.name}</h3>
                                  <div className="flex gap-2 flex-wrap">
                                    <Badge variant="default">Active</Badge>
                                    {jobSite.county_needs_review && (
                                      <Badge className="bg-amber-100 text-amber-900">County unconfirmed</Badge>
                                    )}
                                    {canViewSov() && jobSite.progress_billing && !sovSiteIds.has(jobSite.id) && (
                                      <Badge className="bg-amber-100 text-amber-900">Schedule of values needed</Badge>
                                    )}
                                    <Badge variant="secondary">
                                      {jobSite.is_recurring_monthly ? 'Recurring' : 'Project'}
                                    </Badge>
                                  </div>
                                </div>

                                <div className="grid grid-cols-1 md:grid-cols-2 gap-x-6 gap-y-3">
                                  <div className="space-y-3 min-w-0">
                                    {jobSite.client_name && (
                                      <div className="min-w-0">
                                        <p className="text-[11px] uppercase tracking-wide text-muted-foreground">Customer</p>
                                        <p className="text-sm break-words">{jobSite.client_name}</p>
                                      </div>
                                    )}
                                    {jobSite.address && (
                                      <div className="min-w-0">
                                        <p className="text-[11px] uppercase tracking-wide text-muted-foreground">{jobSite.is_recurring_monthly ? 'Address' : 'Site address'}</p>
                                        <p className="text-sm break-words">{jobSite.address}</p>
                                      </div>
                                    )}
                                    {jobSite.contact_person && (
                                      <div className="min-w-0">
                                        <p className="text-[11px] uppercase tracking-wide text-muted-foreground">Site contact</p>
                                        <p className="text-sm break-words">{jobSite.contact_person}</p>
                                      </div>
                                    )}
                                    {jobSite.contact_phone && (
                                      <div className="min-w-0">
                                        <p className="text-[11px] uppercase tracking-wide text-muted-foreground">Phone</p>
                                        <a
                                          href={`tel:${jobSite.contact_phone}`}
                                          onClick={(e) => e.stopPropagation()}
                                          className="text-sm text-primary break-words underline-offset-2 hover:underline"
                                        >
                                          {jobSite.contact_phone}
                                        </a>
                                      </div>
                                    )}
                                    {jobSite.is_recurring_monthly && jobSite.contact_email && (
                                      <div className="min-w-0">
                                        <p className="text-[11px] uppercase tracking-wide text-muted-foreground">Email</p>
                                        <p className="text-sm break-all">{jobSite.contact_email}</p>
                                      </div>
                                    )}
                                  </div>

                                  <div className="space-y-3 min-w-0">
                                    {jobSite.estimated_duration && (
                                      <div className="min-w-0">
                                        <p className="text-[11px] uppercase tracking-wide text-muted-foreground">Duration</p>
                                        <p className="text-sm break-words">{jobSite.estimated_duration}</p>
                                      </div>
                                    )}
                                    {jobSite.budget_info && (
                                      <div className="min-w-0">
                                        <p className="text-[11px] uppercase tracking-wide text-muted-foreground">Budget</p>
                                        <p className="text-sm break-words">{jobSite.budget_info}</p>
                                      </div>
                                    )}
                                  </div>
                                </div>

                                {/* Budget Widget */}
                                {jobSite.budgeted_hours && (
                                  <div className="mt-4">
                                    <JobBudgetingWidget jobSite={jobSite} />
                                  </div>
                                )}

                                {/* Instructions and Safety — full detail on larger screens; tap the card on mobile */}
                                {(jobSite.special_instructions || jobSite.access_instructions || jobSite.safety_requirements) && (
                                  <div className="mt-4 space-y-2 pt-4 border-t hidden md:block">
                                    {jobSite.special_instructions && (
                                      <div>
                                        <p className="text-sm font-semibold flex items-center gap-1">
                                          <FileText className="h-3 w-3" />
                                          Special Instructions
                                        </p>
                                        <p className="text-sm text-muted-foreground whitespace-pre-wrap">{jobSite.special_instructions}</p>
                                      </div>
                                    )}
                                    {jobSite.access_instructions && (
                                      <div>
                                        <p className="text-sm font-semibold flex items-center gap-1">
                                          <Lock className="h-3 w-3" />
                                          Access Instructions
                                          <Badge variant="outline" className="ml-2 text-xs">Secure</Badge>
                                        </p>
                                        <p className="text-sm text-muted-foreground whitespace-pre-wrap">{jobSite.access_instructions}</p>
                                      </div>
                                    )}
                                    {jobSite.safety_requirements && (
                                      <div>
                                        <p className="text-sm font-semibold flex items-center gap-1">
                                          <Shield className="h-3 w-3" />
                                          Safety Requirements
                                        </p>
                                        <p className="text-sm text-muted-foreground whitespace-pre-wrap">{jobSite.safety_requirements}</p>
                                      </div>
                                    )}
                                  </div>
                                )}
                              </div>

                              <div className="flex gap-2 md:ml-4 shrink-0 pt-1 md:pt-0 border-t md:border-t-0 mt-1 md:mt-0 justify-end">
                                {(jobSite as any).qr_code_token && (
                                  <QRCodeDisplay
                                    jobSiteId={jobSite.id}
                                    jobSiteName={jobSite.name}
                                    token={(jobSite as any).qr_code_token}
                                  />
                                )}
                                <Button
                                  variant="outline"
                                  size="sm"
                                  onClick={(e) => { e.stopPropagation(); openEditDialog(jobSite); }}
                                >
                                  <Edit2 className="h-4 w-4" />
                                </Button>
                                <Button
                                  variant="outline"
                                  size="sm"
                                  onClick={(e) => { e.stopPropagation(); toggleJobSiteStatus(jobSite); }}
                                >
                                  <Switch className="h-4 w-4" />
                                </Button>
                                <AlertDialog>
                                  <AlertDialogTrigger asChild>
                                    <Button
                                      variant="outline"
                                      size="sm"
                                      className="text-destructive hover:text-destructive"
                                      onClick={(e) => e.stopPropagation()}
                                    >
                                      <Trash2 className="h-4 w-4" />
                                    </Button>
                                  </AlertDialogTrigger>
                                  <AlertDialogContent>
                                    <AlertDialogHeader>
                                      <AlertDialogTitle>Delete Account</AlertDialogTitle>
                                      <AlertDialogDescription>
                                        Are you sure you want to delete "{jobSite.name}"? This action cannot be undone.
                                      </AlertDialogDescription>
                                    </AlertDialogHeader>
                                    <AlertDialogFooter>
                                      <AlertDialogCancel>Cancel</AlertDialogCancel>
                                      <AlertDialogAction
                                        onClick={() => deleteJobSite(jobSite)}
                                        className="bg-destructive text-destructive-foreground hover:bg-destructive/90"
                                      >
                                        Delete
                                      </AlertDialogAction>
                                    </AlertDialogFooter>
                                  </AlertDialogContent>
                                </AlertDialog>
                              </div>
                            </div>
                          </CardContent>
                        </Card>
                      ))}
                    </div>
                  )}
                </div>

                {/* Inactive Job Sites */}
                {showInactive && inactiveJobSites.length > 0 && (
                  <div className="space-y-4 mt-8">
                    <h3 className="text-lg font-semibold flex items-center gap-2 text-muted-foreground">
                      <Building2 className="h-5 w-5" />
                      Inactive {entityLabel}s ({inactiveJobSites.length})
                    </h3>
                    <div className="grid gap-4">
                      {inactiveJobSites.map((jobSite) => (
                        <Card key={jobSite.id} className="opacity-60">
                          <CardContent className="p-4 md:p-6">
                            <div className="flex items-start justify-between gap-2 flex-wrap md:flex-nowrap">
                              <div className="flex-1 min-w-0">
                                <div className="flex items-center gap-2 md:gap-3 mb-2 flex-wrap">
                                  <h3 className="text-base md:text-lg font-semibold break-words">{jobSite.name}</h3>
                                  <Badge variant="secondary">Inactive</Badge>
                                </div>

                                <div className="grid grid-cols-1 md:grid-cols-2 gap-4 mt-4">
                                  <div className="space-y-2 min-w-0">
                                    {jobSite.client_name && (
                                      <p className="text-sm break-words"><strong>Client:</strong> {jobSite.client_name}</p>
                                    )}
                                    {jobSite.address && (
                                      <p className="text-sm break-words"><strong>Address:</strong> {jobSite.address}</p>
                                    )}
                                  </div>
                                </div>
                              </div>

                              <div className="flex gap-2 md:ml-4 shrink-0">
                                <Button
                                  variant="outline"
                                  size="sm"
                                  onClick={(e) => { e.stopPropagation(); openEditDialog(jobSite); }}
                                >
                                  <Edit2 className="h-4 w-4" />
                                </Button>
                                <Button
                                  variant="outline"
                                  size="sm"
                                  onClick={(e) => { e.stopPropagation(); toggleJobSiteStatus(jobSite); }}
                                >
                                  <Switch className="h-4 w-4" />
                                </Button>
                                <AlertDialog>
                                  <AlertDialogTrigger asChild>
                                    <Button
                                      variant="outline"
                                      size="sm"
                                      className="text-destructive hover:text-destructive"
                                      onClick={(e) => e.stopPropagation()}
                                    >
                                      <Trash2 className="h-4 w-4" />
                                    </Button>
                                  </AlertDialogTrigger>
                                  <AlertDialogContent>
                                    <AlertDialogHeader>
                                      <AlertDialogTitle>Delete Inactive Account</AlertDialogTitle>
                                      <AlertDialogDescription>
                                        Are you sure you want to permanently delete "{jobSite.name}"? This action cannot be undone. Accounts with existing schedules, time entries, or work orders cannot be deleted.
                                      </AlertDialogDescription>
                                    </AlertDialogHeader>
                                    <AlertDialogFooter>
                                      <AlertDialogCancel>Cancel</AlertDialogCancel>
                                      <AlertDialogAction
                                        onClick={() => deleteJobSite(jobSite)}
                                        className="bg-destructive text-destructive-foreground hover:bg-destructive/90"
                                      >
                                        Delete
                                      </AlertDialogAction>
                                    </AlertDialogFooter>
                                  </AlertDialogContent>
                                </AlertDialog>
                              </div>
                            </div>
                          </CardContent>
                        </Card>
                      ))}
                    </div>
                  </div>
                )}
              </>
            )}
          </div>
        </TabsContent>

        <TabsContent value="quality" className="mt-6">
          <QualityControlDashboard />
        </TabsContent>
      </Tabs>
    </div>
  );
}
