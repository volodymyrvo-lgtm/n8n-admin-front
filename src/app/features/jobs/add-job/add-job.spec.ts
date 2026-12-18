import { TestBed } from '@angular/core/testing';
import { provideRouter, Router } from '@angular/router';
import { provideHttpClient } from '@angular/common/http';
import { HttpTestingController, provideHttpClientTesting } from '@angular/common/http/testing';
import { provideTranslateService } from '@ngx-translate/core';
import { vi } from 'vitest';
import { EMAIL_HTML_UPDATE_WEBHOOK_URLS, JobsService, SHORT_COMMUNICATION_UPDATE_WEBHOOK_URLS } from '../../../core/services/jobs.service';
import { ToastService } from '../../../core/services/toast.service';
import { AddJobComponent } from './add-job';

const N8N_URL = 'https://royaleteam.app.n8n.cloud/webhook/6b74d4ba-f397-4534-83ef-7bffe54d1a6f';
const TEST_N8N_URL = 'https://royaleteam.app.n8n.cloud/webhook-test/6b74d4ba-f397-4534-83ef-7bffe54d1a6f';

// AddJobComponent's JobsService dependency now injects AuthService (for
// the jobs websocket, see JobsService.connectJobUpdates) and issues real
// HTTP calls on submit - provide the testing HttpClient so nothing here
// attempts a real network call.
describe('AddJobComponent', () => {
  let httpMock: HttpTestingController;

  beforeEach(async () => {
    await TestBed.configureTestingModule({
      imports: [AddJobComponent],
      providers: [
        provideTranslateService(),
        provideRouter([]),
        provideHttpClient(),
        provideHttpClientTesting(),
      ],
    }).compileComponents();
    httpMock = TestBed.inject(HttpTestingController);
  });

  afterEach(() => {
    httpMock.verify();
  });

  it('does not submit while required fields are empty', () => {
    const fixture = TestBed.createComponent(AddJobComponent);
    fixture.componentInstance.submit();

    expect(fixture.componentInstance['form'].controls.mainRuleSetId.touched).toBe(true);
    expect(fixture.componentInstance['form'].controls.llm.touched).toBe(true);
  });

  it('offers the four LLM options, none picked by default', () => {
    const fixture = TestBed.createComponent(AddJobComponent);
    fixture.detectChanges();
    httpMock.expectOne('http://localhost:3000/rules').flush([]);
    httpMock.expectOne('http://localhost:3000/prompts').flush([]);
    httpMock.expectOne('http://localhost:3000/glossaries').flush([]);
    fixture.detectChanges();

    const el = fixture.nativeElement as HTMLElement;
    const options = Array.from(el.querySelector('#llm')!.querySelectorAll('option')).map((o) =>
      o.getAttribute('value'),
    );

    expect(options).toEqual(['', 'claude_sonnet_5', 'gpt_5_6_sol', 'gpt_6_astra', 'gpt_6_sol']);
    expect(fixture.componentInstance['form'].controls.llm.valid).toBe(false);
  });

  it('creates a job on valid submit: posts the backend and n8n bodies and navigates to /jobs', () => {
    const fixture = TestBed.createComponent(AddJobComponent);
    const jobsService = TestBed.inject(JobsService);
    const toastService = TestBed.inject(ToastService);
    const router = TestBed.inject(Router);
    // navigateByUrl actually performs a route match against provideRouter([])
    // otherwise, which has nothing to match and rejects - mock it out so the
    // test only asserts that navigation was requested, not that it succeeded.
    const navigateSpy = vi.spyOn(router, 'navigateByUrl').mockResolvedValue(true);

    fixture.componentInstance['form'].setValue({
      jobType: 'sms',
      taskStatus: 'new',
      messageType: 'email',
      board: 'ONBOARDING',
      taskDescription: 'Welcome message',
      mainRuleSetId: 'rule-1',
      toneOfVoiceRuleSetId: 'rule-2',
      humanizerRuleSetId: 'rule-3',
      promptId: 'prompt-1',
      glossaryId: '',
      llm: 'claude_sonnet_5',
      isBannerUpdate: false,
      shortJobType: '',
      shortMessageType: '',
      language: '',
      isTesting: false,
    });
    fixture.componentInstance.submit();

    const backendReq = httpMock.expectOne('http://localhost:3000/jobs');
    expect(backendReq.request.method).toBe('POST');
    expect(backendReq.request.body).toEqual({
      steps: { step1: { status: 'pending' } },
      jobType: 'sms',
      taskStatus: 'new',
      messageType: 'email',
      board: 'ONBOARDING',
      taskDescription: 'Welcome message',
      ruleIds: ['rule-1', 'rule-2', 'rule-3'],
      sm: 'prompt-1',
      llm: 'claude_sonnet_5',
    });
    backendReq.flush({
      id: 'new-1',
      steps: { step1: { status: 'pending' } },
      jobType: 'sms',
      taskStatus: 'new',
      messageType: 'email',
      board: 'ONBOARDING',
      taskDescription: 'Welcome message',
      status: 'pending',
      runDate: null,
      createdAt: '2026-09-14T00:00:00.000Z',
      updatedAt: '2026-09-14T00:00:00.000Z',
      sm: 'prompt-1',
      glossaryId: null,
      llm: 'claude_sonnet_5',
      spend: {},
      tableUrl: '',
      runnedById: 'user-1',
      ruleIds: ['rule-1', 'rule-2', 'rule-3'],
    });

    const n8nReq = httpMock.expectOne(N8N_URL);
    expect(n8nReq.request.method).toBe('POST');
    expect(n8nReq.request.body).toEqual({
      taskStatus: 'new',
      messageType: 'email',
      board: 'ONBOARDING',
      taskDescription: 'Welcome message',
      mainRuleSet: 'rule-1',
      toneOfVoice: 'rule-2',
      humanizer: 'rule-3',
      sm: 'prompt-1',
      llm: 'claude_sonnet_5',
      jobId: 'new-1',
    });
    n8nReq.flush({});

    expect(jobsService.jobRuns().length).toBe(1);
    expect(toastService.toasts()[0]?.type).toBe('success');
    expect(navigateSpy).toHaveBeenCalledWith('/jobs');
  });

  it('shows an error toast (without blocking navigation setup) when the n8n trigger fails', () => {
    const fixture = TestBed.createComponent(AddJobComponent);
    const toastService = TestBed.inject(ToastService);
    // Backend still succeeds here, so the component still navigates - mock
    // navigateByUrl for the same reason as above (nothing for it to match).
    vi.spyOn(TestBed.inject(Router), 'navigateByUrl').mockResolvedValue(true);

    fixture.componentInstance['form'].setValue({
      jobType: 'sms',
      taskStatus: 'new',
      messageType: 'email',
      board: 'ONBOARDING',
      taskDescription: 'Welcome message',
      mainRuleSetId: 'rule-1',
      toneOfVoiceRuleSetId: '',
      humanizerRuleSetId: '',
      promptId: 'prompt-1',
      glossaryId: '',
      llm: 'claude_sonnet_5',
      isBannerUpdate: false,
      shortJobType: '',
      shortMessageType: '',
      language: '',
      isTesting: false,
    });
    fixture.componentInstance.submit();

    httpMock.expectOne('http://localhost:3000/jobs').flush({
      id: 'new-1',
      steps: { step1: { status: 'pending' } },
      jobType: 'sms',
      taskStatus: 'new',
      messageType: 'email',
      board: 'ONBOARDING',
      taskDescription: 'Welcome message',
      status: 'pending',
      runDate: null,
      createdAt: '2026-09-14T00:00:00.000Z',
      updatedAt: '2026-09-14T00:00:00.000Z',
      sm: 'prompt-1',
      glossaryId: null,
      llm: 'claude_sonnet_5',
      spend: {},
      tableUrl: '',
      runnedById: 'user-1',
      ruleIds: ['rule-1'],
    });
    httpMock.expectOne(N8N_URL).flush('down', { status: 500, statusText: 'Error' });

    expect(toastService.toasts().some((toast) => toast.type === 'error')).toBe(true);
  });

  it('sends the n8n trigger to the test webhook instead of production when isTesting is on', () => {
    const fixture = TestBed.createComponent(AddJobComponent);
    vi.spyOn(TestBed.inject(Router), 'navigateByUrl').mockResolvedValue(true);

    fixture.componentInstance['form'].setValue({
      jobType: 'sms',
      taskStatus: 'new',
      messageType: 'email',
      board: 'ONBOARDING',
      taskDescription: 'Welcome message',
      mainRuleSetId: 'rule-1',
      toneOfVoiceRuleSetId: 'rule-2',
      humanizerRuleSetId: 'rule-3',
      promptId: 'prompt-1',
      glossaryId: '',
      llm: 'claude_sonnet_5',
      isBannerUpdate: false,
      shortJobType: '',
      shortMessageType: '',
      language: '',
      isTesting: true,
    });
    fixture.componentInstance.submit();

    httpMock.expectOne('http://localhost:3000/jobs').flush({
      id: 'new-1',
      steps: { step1: { status: 'pending' } },
      jobType: 'sms',
      taskStatus: 'new',
      messageType: 'email',
      board: 'ONBOARDING',
      taskDescription: 'Welcome message',
      status: 'pending',
      runDate: null,
      createdAt: '2026-09-14T00:00:00.000Z',
      updatedAt: '2026-09-14T00:00:00.000Z',
      sm: 'prompt-1',
      glossaryId: null,
      llm: 'claude_sonnet_5',
      spend: {},
      tableUrl: '',
      runnedById: 'user-1',
      ruleIds: ['rule-1', 'rule-2', 'rule-3'],
    });

    httpMock.expectNone(N8N_URL);
    httpMock.expectOne(TEST_N8N_URL).flush({});
  });

  it('only offers rule sets tagged for the tone-of-voice / humanizer roles in those fields', () => {
    const fixture = TestBed.createComponent(AddJobComponent);
    // ngOnInit calls ruleSetsService.loadRuleSets(), which issues a real GET -
    // flush it with the fixture data this test cares about before reading the DOM.
    fixture.detectChanges();
    httpMock.expectOne('http://localhost:3000/rules').flush([
      { id: 'rule-1', ruleName: 'Default routing', ruleSet: {}, setType: ['email'] },
      { id: 'rule-2', ruleName: 'Friendly tone', ruleSet: {}, setType: ['toneOfVoice'] },
      { id: 'rule-3', ruleName: 'Simplifier', ruleSet: {}, setType: ['humanaizer'] },
    ]);
    httpMock.expectOne('http://localhost:3000/prompts').flush([{ id: 'prompt-1', name: 'Default', message: 'Hi' }]);
    httpMock.expectOne('http://localhost:3000/glossaries').flush([]);
    fixture.detectChanges();

    const el = fixture.nativeElement as HTMLElement;
    const toneOptions = Array.from(el.querySelector('#toneOfVoiceRuleSet')!.querySelectorAll('option')).map((o) =>
      o.textContent?.trim(),
    );
    const humanizerOptions = Array.from(el.querySelector('#humanizerRuleSet')!.querySelectorAll('option')).map(
      (o) => o.textContent?.trim(),
    );

    expect(toneOptions).toEqual(expect.arrayContaining(['Friendly tone']));
    expect(toneOptions).not.toContain('Simplifier');
    expect(humanizerOptions).toEqual(expect.arrayContaining(['Simplifier']));
    expect(humanizerOptions).not.toContain('Friendly tone');
  });

  it('only offers rule sets tagged for the selected job type in the main rule set field, and updates when the job type changes', () => {
    const fixture = TestBed.createComponent(AddJobComponent);
    fixture.detectChanges();
    httpMock.expectOne('http://localhost:3000/rules').flush([
      { id: 'rule-1', ruleName: 'Default routing', ruleSet: {}, setType: ['email'] },
      { id: 'rule-2', ruleName: 'Friendly tone', ruleSet: {}, setType: ['toneOfVoice'] },
      { id: 'rule-3', ruleName: 'Simplifier', ruleSet: {}, setType: ['humanaizer'] },
      { id: 'rule-4', ruleName: 'SMS blast', ruleSet: {}, setType: ['sms'] },
    ]);
    httpMock.expectOne('http://localhost:3000/prompts').flush([{ id: 'prompt-1', name: 'Default', message: 'Hi' }]);
    httpMock.expectOne('http://localhost:3000/glossaries').flush([]);
    fixture.detectChanges();

    const el = fixture.nativeElement as HTMLElement;
    const mainOptionsFor = () =>
      Array.from(el.querySelector('#mainRuleSet')!.querySelectorAll('option')).map((o) => o.textContent?.trim());

    // Default job type is 'email' - only the email-tagged rule set qualifies.
    expect(mainOptionsFor()).toContain('Default routing');
    expect(mainOptionsFor()).not.toContain('Friendly tone');
    expect(mainOptionsFor()).not.toContain('Simplifier');
    expect(mainOptionsFor()).not.toContain('SMS blast');

    fixture.componentInstance['form'].controls.mainRuleSetId.setValue('rule-1');
    fixture.componentInstance['form'].controls.jobType.setValue('sms');
    fixture.detectChanges();

    // Switching job type re-filters the list to the sms-tagged rule set...
    expect(mainOptionsFor()).toContain('SMS blast');
    expect(mainOptionsFor()).not.toContain('Default routing');
    // ...and clears the previous selection, since it's no longer offered.
    expect(fixture.componentInstance['form'].controls.mainRuleSetId.value).toBe('');
  });

  describe('update task status', () => {
    function loadFixtureData(fixture: ReturnType<typeof TestBed.createComponent<AddJobComponent>>): void {
      fixture.detectChanges();
      httpMock.expectOne('http://localhost:3000/rules').flush([
        { id: 'rule-1', ruleName: 'Default routing', ruleSet: {}, setType: ['email'] },
      ]);
      httpMock.expectOne('http://localhost:3000/prompts').flush([{ id: 'prompt-1', name: 'Default', message: 'Hi' }]);
      httpMock.expectOne('http://localhost:3000/glossaries').flush([]);
      fixture.detectChanges();
    }

    it('hides system message, LLM, main rule set, tone of voice and humanizer once the task status is update, and clears them', () => {
      const fixture = TestBed.createComponent(AddJobComponent);
      loadFixtureData(fixture);

      const el = fixture.nativeElement as HTMLElement;
      expect(el.querySelector('#systemMessage')).toBeTruthy();
      expect(el.querySelector('#llm')).toBeTruthy();
      expect(el.querySelector('#mainRuleSet')).toBeTruthy();
      expect(el.querySelector('#toneOfVoiceRuleSet')).toBeTruthy();
      expect(el.querySelector('#humanizerRuleSet')).toBeTruthy();

      const form = fixture.componentInstance['form'];
      form.controls.promptId.setValue('prompt-1');
      form.controls.llm.setValue('claude_sonnet_5');
      form.controls.mainRuleSetId.setValue('rule-1');
      form.controls.toneOfVoiceRuleSetId.setValue('rule-2');
      form.controls.humanizerRuleSetId.setValue('rule-3');
      form.controls.taskStatus.setValue('update');
      fixture.detectChanges();

      expect(el.querySelector('#systemMessage')).toBeNull();
      expect(el.querySelector('#llm')).toBeNull();
      expect(el.querySelector('#mainRuleSet')).toBeNull();
      expect(el.querySelector('#glossary')).toBeNull();
      expect(el.querySelector('#toneOfVoiceRuleSet')).toBeNull();
      expect(el.querySelector('#humanizerRuleSet')).toBeNull();

      // Every field the UI just hid is cleared and no longer required...
      expect(form.controls.promptId.value).toBe('');
      expect(form.controls.llm.value).toBe('');
      expect(form.controls.mainRuleSetId.value).toBe('');
      expect(form.controls.toneOfVoiceRuleSetId.value).toBe('');
      expect(form.controls.humanizerRuleSetId.value).toBe('');
      expect(form.valid).toBe(false); // taskDescription is still untouched/empty

      form.controls.taskDescription.setValue('Move user to onboarding board');
      expect(form.valid).toBe(true);

      form.controls.taskStatus.setValue('new');
      fixture.detectChanges();

      expect(el.querySelector('#systemMessage')).toBeTruthy();
      expect(el.querySelector('#llm')).toBeTruthy();
      expect(el.querySelector('#mainRuleSet')).toBeTruthy();
      expect(form.controls.promptId.valid).toBe(false);
      expect(form.controls.llm.valid).toBe(false);
      expect(form.controls.mainRuleSetId.valid).toBe(false);
    });

    it('posts an update job with empty sm/llm/ruleIds and mainRuleSet/toneOfVoice/humanizer', () => {
      const fixture = TestBed.createComponent(AddJobComponent);
      const router = TestBed.inject(Router);
      vi.spyOn(router, 'navigateByUrl').mockResolvedValue(true);
      loadFixtureData(fixture);

      fixture.componentInstance['form'].setValue({
        jobType: 'email',
        taskStatus: 'update',
        messageType: 'email',
        board: 'ONBOARDING',
        taskDescription: 'Move user to onboarding board',
        mainRuleSetId: '',
        toneOfVoiceRuleSetId: '',
        humanizerRuleSetId: '',
        promptId: '',
        glossaryId: '',
        llm: '',
        isBannerUpdate: false,
        shortJobType: '',
        shortMessageType: '',
        language: '',
        isTesting: false,
      });
      // setValue() alone doesn't re-run syncTaskStatusFields (an effect,
      // flushed by change detection) - without this, mainRuleSetId/
      // promptId/llm would still carry their stale "required" validators
      // from before the task status flipped, and the form would wrongly
      // report itself invalid.
      fixture.detectChanges();
      fixture.componentInstance.submit();

      const backendReq = httpMock.expectOne('http://localhost:3000/jobs');
      expect(backendReq.request.body).toEqual({
        steps: { step1: { status: 'pending' } },
        jobType: 'email',
        taskStatus: 'update',
        messageType: 'email',
        board: 'ONBOARDING',
        taskDescription: 'Move user to onboarding board',
        ruleIds: [],
        sm: '',
        llm: '',
      });
      backendReq.flush({
        id: 'new-3',
        steps: { step1: { status: 'pending' } },
        jobType: 'email',
        taskStatus: 'update',
        messageType: 'email',
        board: 'ONBOARDING',
        taskDescription: 'Move user to onboarding board',
        status: 'pending',
        runDate: null,
        createdAt: '2026-09-14T00:00:00.000Z',
        updatedAt: '2026-09-14T00:00:00.000Z',
        sm: '',
        glossaryId: null,
        llm: '',
        spend: {},
        tableUrl: '',
        runnedById: 'user-1',
        ruleIds: [],
      });

      const n8nReq = httpMock.expectOne(N8N_URL);
      expect(n8nReq.request.body).toEqual({
        taskStatus: 'update',
        messageType: 'email',
        board: 'ONBOARDING',
        taskDescription: 'Move user to onboarding board',
        mainRuleSet: '',
        toneOfVoice: '',
        humanizer: '',
        sm: '',
        llm: '',
        jobId: 'new-3',
      });
      n8nReq.flush({});
    });
  });

  describe('localization task status', () => {
    function loadFixtureData(fixture: ReturnType<typeof TestBed.createComponent<AddJobComponent>>): void {
      fixture.detectChanges();
      httpMock.expectOne('http://localhost:3000/rules').flush([
        { id: 'rule-1', ruleName: 'Default routing', ruleSet: {}, setType: ['email'] },
        { id: 'rule-2', ruleName: 'Friendly tone', ruleSet: {}, setType: ['toneOfVoice'] },
        { id: 'rule-3', ruleName: 'Simplifier', ruleSet: {}, setType: ['humanaizer'] },
      ]);
      httpMock.expectOne('http://localhost:3000/prompts').flush([{ id: 'prompt-1', name: 'Default', message: 'Hi' }]);
      httpMock.expectOne('http://localhost:3000/glossaries').flush([
        {
          id: 'glossary-1',
          glossaryName: 'en_az_glossary',
          setType: [],
          allGlossRules: {
            entries: [],
            purpose: '',
            instructions: {},
            language_pair: 'en_az',
            schema_version: '1.0',
            source_language: 'EN',
            target_language: 'AZ',
          },
          createdAt: '2026-09-14T00:00:00.000Z',
          updatedAt: '2026-09-14T00:00:00.000Z',
        },
      ]);
      fixture.detectChanges();
    }

    it('swaps the main rule set field for a glossary field once the task status is localization', () => {
      const fixture = TestBed.createComponent(AddJobComponent);
      loadFixtureData(fixture);

      const el = fixture.nativeElement as HTMLElement;
      expect(el.querySelector('#mainRuleSet')).toBeTruthy();
      expect(el.querySelector('#glossary')).toBeNull();

      fixture.componentInstance['form'].controls.mainRuleSetId.setValue('rule-1');
      fixture.componentInstance['form'].controls.taskStatus.setValue('localization');
      fixture.detectChanges();

      expect(el.querySelector('#mainRuleSet')).toBeNull();
      expect(el.querySelector('#glossary')).toBeTruthy();
      // The now-hidden main rule set is cleared and no longer required...
      expect(fixture.componentInstance['form'].controls.mainRuleSetId.value).toBe('');
      expect(fixture.componentInstance['form'].controls.mainRuleSetId.valid).toBe(true);
      // ...while the glossary field is required in its place.
      expect(fixture.componentInstance['form'].controls.glossaryId.valid).toBe(false);

      fixture.componentInstance['form'].controls.taskStatus.setValue('new');
      fixture.detectChanges();

      expect(el.querySelector('#mainRuleSet')).toBeTruthy();
      expect(el.querySelector('#glossary')).toBeNull();
      expect(fixture.componentInstance['form'].controls.mainRuleSetId.valid).toBe(false);
      expect(fixture.componentInstance['form'].controls.glossaryId.valid).toBe(true);
    });

    it('posts the localization-shaped n8n body (glossaries instead of mainRuleSet)', () => {
      const fixture = TestBed.createComponent(AddJobComponent);
      const router = TestBed.inject(Router);
      vi.spyOn(router, 'navigateByUrl').mockResolvedValue(true);
      loadFixtureData(fixture);

      fixture.componentInstance['form'].setValue({
        jobType: 'sms',
        taskStatus: 'localization',
        messageType: 'email',
        board: 'ONBOARDING',
        taskDescription: 'id 13 ru',
        mainRuleSetId: '',
        toneOfVoiceRuleSetId: 'rule-2',
        humanizerRuleSetId: 'rule-3',
        promptId: 'prompt-1',
        glossaryId: 'glossary-1',
        llm: 'gpt_6_astra',
        isBannerUpdate: false,
        shortJobType: '',
        shortMessageType: '',
        language: '',
        isTesting: false,
      });
      // setValue() alone doesn't re-run syncLocalizationFields (an effect,
      // flushed by change detection) - without this, mainRuleSetId would
      // still carry its stale "required" validator from before the task
      // status flipped, and the form would wrongly report itself invalid.
      fixture.detectChanges();
      fixture.componentInstance.submit();

      const backendReq = httpMock.expectOne('http://localhost:3000/jobs');
      expect(backendReq.request.body.ruleIds).toEqual(['rule-2', 'rule-3']);
      backendReq.flush({
        id: 'new-2',
        steps: { step1: { status: 'pending' } },
        jobType: 'sms',
        taskStatus: 'localization',
        messageType: 'email',
        board: 'ONBOARDING',
        taskDescription: 'id 13 ru',
        status: 'pending',
        runDate: null,
        createdAt: '2026-09-14T00:00:00.000Z',
        updatedAt: '2026-09-14T00:00:00.000Z',
        sm: 'prompt-1',
        glossaryId: 'glossary-1',
        llm: 'gpt_6_astra',
        spend: {},
        tableUrl: '',
        runnedById: 'user-1',
        ruleIds: ['rule-2', 'rule-3'],
      });

      const n8nReq = httpMock.expectOne(N8N_URL);
      expect(n8nReq.request.body).toEqual({
        taskStatus: 'localization',
        messageType: 'email',
        board: 'ONBOARDING',
        taskDescription: 'id 13 ru',
        mainRuleSet: '',
        toneOfVoice: 'rule-2',
        humanizer: 'rule-3',
        glossaries: 'glossary-1',
        sm: 'prompt-1',
        llm: 'gpt_6_astra',
        jobId: 'new-2',
      });
      n8nReq.flush({});
    });
  });

  describe('email HTML update task statuses', () => {
    const WELCOME = { live: 'https://n8n.test/webhook/welcome', test: 'https://n8n.test/webhook-test/welcome' };
    const SYSTEM = { live: 'https://n8n.test/webhook/system', test: 'https://n8n.test/webhook-test/system' };

    // Churn 15 / Churn 30 share the welcome webhooks.
    const ALL_URLS = {
      welcome_email_html_update: WELCOME,
      system_email_html_update: SYSTEM,
      churn_15_html_update: WELCOME,
      churn_30_html_update: WELCOME,
    };

    function setup(urls = ALL_URLS) {
      // The record is created per test injector, so overwriting it here doesn't leak into other tests.
      Object.assign(TestBed.inject(EMAIL_HTML_UPDATE_WEBHOOK_URLS), urls);
      const fixture = TestBed.createComponent(AddJobComponent);
      fixture.detectChanges();
      httpMock.expectOne('http://localhost:3000/rules').flush([]);
      httpMock.expectOne('http://localhost:3000/prompts').flush([]);
      httpMock.expectOne('http://localhost:3000/glossaries').flush([]);
      fixture.detectChanges();
      vi.spyOn(TestBed.inject(Router), 'navigateByUrl').mockResolvedValue(true);
      return fixture;
    }

    function selectStatus(fixture: ReturnType<typeof setup>, status: string) {
      fixture.componentInstance['form'].controls.taskStatus.setValue(status as never);
      fixture.detectChanges();
      return fixture.nativeElement as HTMLElement;
    }

    const FIELD_IDS = ['jobType', 'messageType', 'board', 'systemMessage', 'llm', 'mainRuleSet', 'glossary', 'toneOfVoiceRuleSet', 'humanizerRuleSet'];

    it('offers all four statuses', () => {
      const el = setup().nativeElement as HTMLElement;
      const options = Array.from(el.querySelectorAll('#taskStatus option')).map((o) => o.getAttribute('value'));
      expect(options).toContain('welcome_email_html_update');
      expect(options).toContain('system_email_html_update');
      expect(options).toContain('churn_15_html_update');
      expect(options).toContain('churn_30_html_update');
    });

    describe.each([
      ['churn_15_html_update', WELCOME],
      ['churn_30_html_update', WELCOME],
    ] as const)('%s', (status, urls) => {
      it('shows only the task description, the banner switch and the test toggle', () => {
        const fixture = setup();
        const el = selectStatus(fixture, status);

        for (const id of FIELD_IDS) {
          expect(el.querySelector('#' + id), id).toBeNull();
        }
        expect(el.querySelector('#taskDescription')).toBeTruthy();
        expect(el.querySelector('[data-testid="is-banner-update"]')).toBeTruthy();
        expect(el.querySelector('input[formControlName="isTesting"]')).toBeTruthy();
      });

      it('is valid with just a task description, and not without one', () => {
        const fixture = setup();
        selectStatus(fixture, status);
        const form = fixture.componentInstance['form'];

        expect(form.valid).toBe(false);
        form.controls.taskDescription.setValue('Update footer');
        expect(form.valid).toBe(true);
      });

      it('posts the small body with a real isBannerUpdate boolean to the welcome webhook', () => {
        const fixture = setup();
        selectStatus(fixture, status);
        const form = fixture.componentInstance['form'];
        form.controls.taskDescription.setValue('Update footer');
        form.controls.isBannerUpdate.setValue(true);

        fixture.componentInstance.submit();

        const backendReq = httpMock.expectOne('http://localhost:3000/jobs');
        expect(backendReq.request.body).toEqual({
          steps: { step1: { status: 'pending' } },
          taskStatus: status,
          taskDescription: 'Update footer',
          isBannerUpdate: true,
        });
        backendReq.flush({ id: 'job-1' });

        const n8nReq = httpMock.expectOne(urls.live);
        expect(n8nReq.request.body).toEqual({
          taskStatus: status,
          taskDescription: 'Update footer',
          isBannerUpdate: true,
          jobId: 'job-1',
        });
        n8nReq.flush({});
      });

      it('sends isBannerUpdate: false (not omitted) when the switch is off', () => {
        const fixture = setup();
        selectStatus(fixture, status);
        fixture.componentInstance['form'].controls.taskDescription.setValue('Update footer');

        fixture.componentInstance.submit();

        const backendReq = httpMock.expectOne('http://localhost:3000/jobs');
        expect(backendReq.request.body.isBannerUpdate).toBe(false);
        backendReq.flush({ id: 'job-1' });
        const n8nReq = httpMock.expectOne(urls.live);
        expect(n8nReq.request.body.isBannerUpdate).toBe(false);
        n8nReq.flush({});
      });

      it('uses the welcome test webhook when the testing toggle is on', () => {
        const fixture = setup();
        selectStatus(fixture, status);
        const form = fixture.componentInstance['form'];
        form.controls.taskDescription.setValue('Update footer');
        form.controls.isTesting.setValue(true);

        fixture.componentInstance.submit();

        httpMock.expectOne('http://localhost:3000/jobs').flush({ id: 'job-3' });
        httpMock.expectNone(urls.live);
        httpMock.expectOne(urls.test).flush({});
      });

      it('tells the user when no webhook is configured, without calling n8n', () => {
        const fixture = setup({ ...ALL_URLS, [status]: { live: '', test: '' } });
        const toastError = vi.spyOn(TestBed.inject(ToastService), 'error');
        selectStatus(fixture, status);
        fixture.componentInstance['form'].controls.taskDescription.setValue('Update footer');

        fixture.componentInstance.submit();

        httpMock.expectOne('http://localhost:3000/jobs').flush({ id: 'job-4' });
        expect(toastError).toHaveBeenCalledWith('addJob.n8nNotConfigured');
      });
    });

    it('welcome_email_html_update shows only the task description, the banner switch and the test toggle', () => {
      const fixture = setup();
      const el = selectStatus(fixture, 'welcome_email_html_update');

      for (const id of FIELD_IDS) {
        expect(el.querySelector('#' + id), id).toBeNull();
      }
      expect(el.querySelector('#taskDescription')).toBeTruthy();
      expect(el.querySelector('[data-testid="is-banner-update"]')).toBeTruthy();
      expect(el.querySelector('input[formControlName="isTesting"]')).toBeTruthy();
    });

    it('system_email_html_update shows only the task description (no banner switch)', () => {
      const fixture = setup();
      const el = selectStatus(fixture, 'system_email_html_update');

      for (const id of FIELD_IDS) {
        expect(el.querySelector('#' + id), id).toBeNull();
      }
      expect(el.querySelector('#taskDescription')).toBeTruthy();
      expect(el.querySelector('[data-testid="is-banner-update"]')).toBeNull();
    });

    it('is valid with just a task description, and not without one', () => {
      const fixture = setup();
      selectStatus(fixture, 'welcome_email_html_update');
      const form = fixture.componentInstance['form'];

      expect(form.valid).toBe(false);
      form.controls.taskDescription.setValue('Update footer');
      expect(form.valid).toBe(true);
    });

    it('posts the small welcome body with a real isBannerUpdate boolean to the welcome webhook', () => {
      const fixture = setup();
      selectStatus(fixture, 'welcome_email_html_update');
      const form = fixture.componentInstance['form'];
      form.controls.taskDescription.setValue('Update footer');
      form.controls.isBannerUpdate.setValue(true);

      fixture.componentInstance.submit();

      const backendReq = httpMock.expectOne('http://localhost:3000/jobs');
      expect(backendReq.request.body).toEqual({
        steps: { step1: { status: 'pending' } },
        taskStatus: 'welcome_email_html_update',
        taskDescription: 'Update footer',
        isBannerUpdate: true,
      });
      backendReq.flush({ id: 'job-1', kind: 'communication', taskStatus: 'welcome_email_html_update', taskDescription: 'Update footer', isBannerUpdate: true, steps: {}, status: 'pending' });

      const n8nReq = httpMock.expectOne(WELCOME.live);
      expect(n8nReq.request.body).toEqual({
        taskStatus: 'welcome_email_html_update',
        taskDescription: 'Update footer',
        isBannerUpdate: true,
        jobId: 'job-1',
      });
      n8nReq.flush({});
    });

    it('sends isBannerUpdate: false (not omitted) when the switch is off', () => {
      const fixture = setup();
      selectStatus(fixture, 'welcome_email_html_update');
      fixture.componentInstance['form'].controls.taskDescription.setValue('Update footer');

      fixture.componentInstance.submit();

      const backendReq = httpMock.expectOne('http://localhost:3000/jobs');
      expect(backendReq.request.body.isBannerUpdate).toBe(false);
      backendReq.flush({ id: 'job-1' });
      const n8nReq = httpMock.expectOne(WELCOME.live);
      expect(n8nReq.request.body.isBannerUpdate).toBe(false);
      n8nReq.flush({});
    });

    it('posts only the task description to the system webhook, and drops a banner flag left over from welcome', () => {
      const fixture = setup();
      const form = fixture.componentInstance['form'];
      selectStatus(fixture, 'welcome_email_html_update');
      form.controls.isBannerUpdate.setValue(true);
      selectStatus(fixture, 'system_email_html_update');
      form.controls.taskDescription.setValue('Fix footer link');

      fixture.componentInstance.submit();

      const backendReq = httpMock.expectOne('http://localhost:3000/jobs');
      expect(backendReq.request.body).toEqual({
        steps: { step1: { status: 'pending' } },
        taskStatus: 'system_email_html_update',
        taskDescription: 'Fix footer link',
      });
      backendReq.flush({ id: 'job-2' });
      const n8nReq = httpMock.expectOne(SYSTEM.live);
      expect(n8nReq.request.body).toEqual({
        taskStatus: 'system_email_html_update',
        taskDescription: 'Fix footer link',
        jobId: 'job-2',
      });
      n8nReq.flush({});
    });

    it('uses the status\'s own test webhook when the testing toggle is on', () => {
      const fixture = setup();
      selectStatus(fixture, 'system_email_html_update');
      const form = fixture.componentInstance['form'];
      form.controls.taskDescription.setValue('Fix footer link');
      form.controls.isTesting.setValue(true);

      fixture.componentInstance.submit();

      httpMock.expectOne('http://localhost:3000/jobs').flush({ id: 'job-3' });
      httpMock.expectNone(SYSTEM.live);
      httpMock.expectOne(SYSTEM.test).flush({});
    });

    it('tells the user when no webhook is configured for the status, without calling n8n', () => {
      const fixture = setup({ ...ALL_URLS, welcome_email_html_update: { live: '', test: '' } });
      const toastError = vi.spyOn(TestBed.inject(ToastService), 'error');
      selectStatus(fixture, 'welcome_email_html_update');
      fixture.componentInstance['form'].controls.taskDescription.setValue('Update footer');

      fixture.componentInstance.submit();

      httpMock.expectOne('http://localhost:3000/jobs').flush({ id: 'job-4' });
      expect(toastError).toHaveBeenCalledWith('addJob.n8nNotConfigured');
    });
  });

  describe('short_communication_update task status', () => {
    const URLS = { live: 'https://n8n.test/webhook/short', test: 'https://n8n.test/webhook-test/short' };

    function setup(urls = URLS) {
      Object.assign(TestBed.inject(SHORT_COMMUNICATION_UPDATE_WEBHOOK_URLS), urls);
      const fixture = TestBed.createComponent(AddJobComponent);
      fixture.detectChanges();
      httpMock.expectOne('http://localhost:3000/rules').flush([]);
      httpMock.expectOne('http://localhost:3000/prompts').flush([]);
      httpMock.expectOne('http://localhost:3000/glossaries').flush([]);
      fixture.detectChanges();
      vi.spyOn(TestBed.inject(Router), 'navigateByUrl').mockResolvedValue(true);
      fixture.componentInstance['form'].controls.taskStatus.setValue('short_communication_update');
      fixture.detectChanges();
      return fixture;
    }

    function fill(fixture: ReturnType<typeof setup>, jobType = 'Account reactived', messageType = 'SMS', language = 'EN') {
      const form = fixture.componentInstance['form'];
      form.controls.shortJobType.setValue(jobType);
      form.controls.shortMessageType.setValue(messageType);
      form.controls.language.setValue(language);
    }

    it('offers the status', () => {
      const el = setup().nativeElement as HTMLElement;
      const options = Array.from(el.querySelectorAll('#taskStatus option')).map((o) => o.getAttribute('value'));
      expect(options).toContain('short_communication_update');
    });

    it('shows only job type, message type, language and the test toggle', () => {
      const el = setup().nativeElement as HTMLElement;
      for (const id of ['jobType', 'messageType', 'board', 'taskDescription', 'systemMessage', 'llm', 'mainRuleSet', 'glossary', 'toneOfVoiceRuleSet', 'humanizerRuleSet']) {
        expect(el.querySelector('#' + id), id).toBeNull();
      }
      expect(el.querySelectorAll('#shortJobType option:not([value=""])').length).toBe(27);
      expect(Array.from(el.querySelectorAll('#shortMessageType option:not([value=""])')).map((o) => o.getAttribute('value'))).toEqual([
        'SMS',
        'WhatsApp',
        'Mobile Push',
        'Notification Center',
      ]);
      expect(Array.from(el.querySelectorAll('#language option:not([value=""])')).map((o) => o.getAttribute('value'))).toEqual(['EN', 'AZ', 'RU']);
      expect(el.querySelector('input[formControlName="isTesting"]')).toBeTruthy();
    });

    it('needs all three values', () => {
      const fixture = setup();
      const form = fixture.componentInstance['form'];
      expect(form.valid).toBe(false);
      form.controls.shortJobType.setValue('Bet Voided');
      form.controls.shortMessageType.setValue('SMS');
      expect(form.valid).toBe(false);
      form.controls.language.setValue('AZ');
      expect(form.valid).toBe(true);
    });

    it('posts the labels and language to the backend and overview/channel/lowercase language/jobid to n8n', () => {
      const fixture = setup();
      fill(fixture, 'Account reactived', 'SMS', 'EN');

      fixture.componentInstance.submit();

      const backendReq = httpMock.expectOne('http://localhost:3000/jobs');
      expect(backendReq.request.body).toEqual({
        steps: { step1: { status: 'pending' } },
        taskStatus: 'short_communication_update',
        jobType: 'Account reactived',
        messageType: 'sms',
        language: 'EN',
      });
      backendReq.flush({ id: 'job-1' });

      const n8nReq = httpMock.expectOne(URLS.live);
      expect(n8nReq.request.body).toEqual({
        overview: 'Account reactived',
        channel: 'SMS',
        language: 'en',
        jobid: 'job-1',
      });
      n8nReq.flush({});
    });

    it('sends the message type to the backend in snake_case, and the label to n8n', () => {
      const fixture = setup();
      fill(fixture, 'Funds Seized', 'Notification Center', 'AZ');

      fixture.componentInstance.submit();

      const backendReq = httpMock.expectOne('http://localhost:3000/jobs');
      expect(backendReq.request.body.messageType).toBe('notification_center');
      backendReq.flush({ id: 'job-5' });
      const n8nReq = httpMock.expectOne(URLS.live);
      expect(n8nReq.request.body.channel).toBe('Notification Center');
      n8nReq.flush({});
    });

    it('maps every channel to its snake_case form', () => {
      const service = TestBed.inject(JobsService);
      const bodies = ['SMS', 'WhatsApp', 'Mobile Push', 'Notification Center'].map(
        (channel) =>
          service.buildShortCommunicationBackendPayload({
            shortJobType: 'Bet Voided',
            shortMessageType: channel,
            language: 'EN',
          } as never).messageType,
      );
      expect(bodies).toEqual(['sms', 'whatsapp', 'mobile_push', 'notification_center']);
    });

    it('uses the test webhook when the testing toggle is on', () => {
      const fixture = setup();
      fill(fixture, 'Funds Seized', 'Mobile Push', 'RU');
      fixture.componentInstance['form'].controls.isTesting.setValue(true);

      fixture.componentInstance.submit();

      httpMock.expectOne('http://localhost:3000/jobs').flush({ id: 'job-2' });
      httpMock.expectNone(URLS.live);
      httpMock.expectOne(URLS.test).flush({});
    });

    it('tells the user when no webhook is configured, without calling n8n', () => {
      const fixture = setup({ live: '', test: '' });
      const toastError = vi.spyOn(TestBed.inject(ToastService), 'error');
      fill(fixture);

      fixture.componentInstance.submit();

      httpMock.expectOne('http://localhost:3000/jobs').flush({ id: 'job-3' });
      expect(toastError).toHaveBeenCalledWith('addJob.n8nNotConfigured');
    });

    it('drops the picked values when switching back to another status, and asks for the task description again', () => {
      const fixture = setup();
      fill(fixture);
      const form = fixture.componentInstance['form'];

      form.controls.taskStatus.setValue('new');
      fixture.detectChanges();

      expect(form.controls.shortJobType.value).toBe('');
      expect(form.controls.language.value).toBe('');
      expect(form.controls.taskDescription.hasError('required')).toBe(true);
    });
  });
});
