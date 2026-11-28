import type { Checklist } from '../types/checklist.types';

export type InstallerChecklistTemplate = {
  id: string;
  marketBadge: string;
  shortLabel: string;
  name: string;
  description: string;
  checklist: Checklist;
};

const LATAM_SOLAR_WALLBOX_CHECKLIST: Checklist = {
  name: 'LATAM Residential Solar & EV Wallbox Survey — ES/EN',
  type: 'h360Offer',
  blocks: [
    {
      name: 'Roof & Solar Array Survey (Techo y Arreglo FV)',
      textColor: '#FFFFFF',
      backgroundColor: '#0F766E',
      segments: [
        {
          name: 'Roof Material, Azimuth & Shading',
          textColor: '#FFFFFF',
          backgroundColor: '#0D9488',
          items: [
            {
              id: 'latam-roof-material',
              type: 'Radio',
              title: 'Roof Material & Structure (Tipo de Techo)',
              description:
                'Select the primary roof covering to determine mounting rail anchors.',
              required: true,
              isDropdown: false,
              parts: [
                { id: 'latam-roof-clay', text: 'Clay / Spanish Tile (Teja)' },
                { id: 'latam-roof-concrete', text: 'Flat Concrete Slab (Losa)' },
                { id: 'latam-roof-metal', text: 'Corrugated Metal (Lámina)' },
              ],
            },
            {
              id: 'latam-roof-azimuth',
              type: 'Freetext',
              title: 'Roof Azimuth & Tilt Angle (Orientación e Inclinación)',
              description:
                'Record primary roof azimuth in degrees (North/South facing) and pitch.',
              required: true,
              rows: 1,
              isSingleLine: true,
            },
            {
              id: 'latam-roof-photos',
              type: 'Image',
              title: 'Roof & Shading Photos',
              description:
                'Capture unobstructed roof plane views and nearby parapet or tree shading.',
              parts: [
                {
                  id: 'latam-img-roof-overview',
                  title: 'Roof Plane & Shading Overview',
                  description:
                    'Full roof section showing tile/slab condition and water tanks.',
                  required: true,
                  maxAttachments: 4,
                  allowedAttachmentType: 'Image',
                },
              ],
            },
          ],
        },
      ],
    },
    {
      name: 'Breaker Panel, Net-Metering & EV Wallbox',
      textColor: '#FFFFFF',
      backgroundColor: '#0284C7',
      segments: [
        {
          name: 'Breaker Panel & Net-Metering (Medición Neta)',
          textColor: '#FFFFFF',
          backgroundColor: '#0369A1',
          items: [
            {
              id: 'latam-net-metering-checks',
              type: 'Checkbox',
              title: 'Utility Net-Metering & Panel Readiness',
              description:
                'Verify bi-directional utility meter eligibility and main breaker capacity.',
              parts: [
                {
                  id: 'latam-chk-bidirectional',
                  text: 'Bi-directional net-metering contract eligible (CFE / Enel)',
                  required: true,
                },
                {
                  id: 'latam-chk-breaker-220v',
                  text: 'Main breaker panel has 220V split-phase & spare 2-pole slot',
                  required: true,
                },
              ],
            },
            {
              id: 'latam-ev-wallbox-interest',
              type: 'Radio',
              title: 'EV Wallbox Mounting Requested?',
              description:
                'Confirm whether an EV charger is included in this residential survey.',
              required: true,
              isDropdown: false,
              parts: [
                {
                  id: 'latam-ev-yes',
                  text: 'Yes — Dedicated 7.4 kW / 220V Wallbox Circuit',
                },
                {
                  id: 'latam-ev-no',
                  text: 'No — Residential Solar Only',
                },
              ],
            },
            {
              id: 'latam-ev-wallbox-location',
              type: 'Freetext',
              title: 'EV Wallbox Mounting Wall & Cable Run',
              description:
                'Specify garage wall material and estimated conduit distance from main panel.',
              required: true,
              rows: 2,
              isSingleLine: false,
              conditionalAction: {
                action: 'show',
                condition: {
                  type: 'partFilled',
                  filled: true,
                  itemId: 'latam-ev-wallbox-interest',
                  partId: 'latam-ev-yes',
                },
              },
            },
            {
              id: 'latam-panel-photos',
              type: 'Image',
              title: 'Breaker Panel & Wallbox Location Photos',
              description:
                'Document the open breaker panel and proposed EV wallbox mounting zone.',
              parts: [
                {
                  id: 'latam-img-breaker-panel',
                  title: 'Open Main Breaker Panel',
                  description:
                    'Clear photo of breaker ratings, busbar labels, and spare slots.',
                  required: true,
                  maxAttachments: 3,
                  allowedAttachmentType: 'Image',
                },
                {
                  id: 'latam-img-wallbox-wall',
                  title: 'Proposed EV Wallbox Mounting Wall',
                  description:
                    'Garage wall showing parking bay clearance and conduit path.',
                  required: false,
                  maxAttachments: 2,
                  allowedAttachmentType: 'Image',
                },
              ],
            },
          ],
        },
        {
          name: 'Customer Sign-Off (Firma del Cliente)',
          textColor: '#FFFFFF',
          backgroundColor: '#0F172A',
          items: [
            {
              id: 'latam-customer-signature',
              type: 'Signature',
              title: 'Customer Site Survey Confirmation',
              description:
                'Homeowner confirms roof, breaker panel, and EV wallbox survey details.',
              required: true,
              locksSegment: true,
              signingPersonType: 'Customer',
            },
          ],
        },
      ],
    },
  ],
};

const COMMERCIAL_PV_BATTERY_CHECKLIST: Checklist = {
  name: 'Commercial Flat-Roof PV & BESS Technical Audit',
  type: 'b360Offer',
  blocks: [
    {
      name: 'Flat-Roof Membrane & Ballast Load Audit',
      textColor: '#FFFFFF',
      backgroundColor: '#0F766E',
      segments: [
        {
          name: 'Roof Membrane & Structural Reserve',
          textColor: '#FFFFFF',
          backgroundColor: '#0D9488',
          items: [
            {
              id: 'comm-roof-membrane',
              type: 'Radio',
              title: 'Flat-Roof Waterproofing Membrane Type',
              description:
                'Identify roof membrane to specify compatible ballast protection mats.',
              required: true,
              isDropdown: false,
              parts: [
                { id: 'comm-mem-tpo', text: 'TPO / FPO Single-Ply Membrane' },
                { id: 'comm-mem-bitumen', text: 'Multi-Layer Bitumen' },
                { id: 'comm-mem-gravel', text: 'EPDM / Gravel Ballasted Roof' },
              ],
            },
            {
              id: 'comm-ballast-load',
              type: 'Freetext',
              title: 'Allowable Ballast & Dead-Load Reserve (kN/m²)',
              description:
                'Enter verified structural load reserve from building statics or roof core sample.',
              required: true,
              rows: 1,
              isSingleLine: true,
            },
            {
              id: 'comm-roof-photos',
              type: 'Image',
              title: 'Flat-Roof Membrane, Parapet & Drainage Photos',
              description:
                'Document skylights, HVAC units, lightning protection, and parapet height.',
              parts: [
                {
                  id: 'comm-img-flat-roof',
                  title: 'Flat-Roof Overview & Obstructions',
                  description:
                    'Wide shot capturing membrane condition, skylights, and drainage lines.',
                  required: true,
                  maxAttachments: 6,
                  allowedAttachmentType: 'Image',
                },
              ],
            },
          ],
        },
      ],
    },
    {
      name: 'Switchgear, Transformer & BESS Fire-Rated Room',
      textColor: '#FFFFFF',
      backgroundColor: '#1E3A8A',
      segments: [
        {
          name: 'Main Switchgear & BESS Siting',
          textColor: '#FFFFFF',
          backgroundColor: '#1D4ED8',
          items: [
            {
              id: 'comm-switchgear-checks',
              type: 'Checkbox',
              title: 'Transformer & Main Switchgear Verification',
              description:
                'Confirm medium/low-voltage transformer headroom and grid protection bay.',
              parts: [
                {
                  id: 'comm-chk-transformer',
                  text: 'On-site transformer capacity & feeder busbar rating verified',
                  required: true,
                },
                {
                  id: 'comm-chk-grid-relay',
                  text: 'Central grid-protection relay (NA-Schutz) & telemetry space available',
                  required: true,
                },
              ],
            },
            {
              id: 'comm-bess-siting',
              type: 'Radio',
              title: 'Commercial BESS Siting Option',
              description:
                'Select whether battery storage will be installed indoors or in an outdoor container.',
              required: true,
              isDropdown: false,
              parts: [
                {
                  id: 'comm-bess-indoor',
                  text: 'Indoor Fire-Rated Room (F90 Enclosure)',
                },
                {
                  id: 'comm-bess-outdoor',
                  text: 'Outdoor Concrete Pad / Walk-In Container',
                },
              ],
            },
            {
              id: 'comm-bess-fire-room-specs',
              type: 'Freetext',
              title: 'BESS Fire-Rated Room Ventilation & Clearance',
              description:
                'Document F90 fire door width, floor load rating, and HVAC exhaust routing.',
              required: true,
              rows: 2,
              isSingleLine: false,
              conditionalAction: {
                action: 'show',
                condition: {
                  type: 'partFilled',
                  filled: true,
                  itemId: 'comm-bess-siting',
                  partId: 'comm-bess-indoor',
                },
              },
            },
            {
              id: 'comm-electrical-photos',
              type: 'Image',
              title: 'Switchgear & BESS Room Photos',
              description:
                'Capture main switchgear nameplate, busbar layout, and proposed BESS location.',
              parts: [
                {
                  id: 'comm-img-switchgear',
                  title: 'Main Switchgear & Transformer Nameplate',
                  description:
                    'Readable rating plate and main distribution cabinet interior.',
                  required: true,
                  maxAttachments: 4,
                  allowedAttachmentType: 'Image',
                },
                {
                  id: 'comm-img-bess-room',
                  title: 'BESS Fire-Rated Room / Concrete Pad',
                  description:
                    'Clear view of access corridor, ceiling height, and safety clearances.',
                  required: true,
                  maxAttachments: 4,
                  allowedAttachmentType: 'Image',
                },
              ],
            },
          ],
        },
        {
          name: 'Site Manager Technical Sign-Off',
          textColor: '#FFFFFF',
          backgroundColor: '#0F172A',
          items: [
            {
              id: 'comm-site-manager-signature',
              type: 'Signature',
              title: 'Site Manager Technical Audit Confirmation',
              description:
                'Facility manager confirms roof load notes, switchgear access, and BESS siting.',
              required: true,
              locksSegment: true,
              signingPersonType: 'Other',
            },
          ],
        },
      ],
    },
  ],
};

export const INSTALLER_CHECKLIST_TEMPLATES: readonly InstallerChecklistTemplate[] =
  [
    {
      id: 'latam-solar-wallbox',
      marketBadge: 'LATAM · ES/EN',
      shortLabel: 'LATAM Solar + Wallbox',
      name: 'LATAM Residential Solar & EV Wallbox Survey — ES/EN',
      description:
        'Bilingual residential PV + 220V EV wallbox checklist with net-metering checks and conditional wallbox routing.',
      checklist: LATAM_SOLAR_WALLBOX_CHECKLIST,
    },
    {
      id: 'commercial-pv-battery',
      marketBadge: 'C&I · BESS',
      shortLabel: 'Commercial PV + BESS',
      name: 'Commercial Flat-Roof PV & BESS Technical Audit',
      description:
        'Commercial flat-roof membrane & ballast audit with transformer switchgear checks and conditional F90 BESS room specs.',
      checklist: COMMERCIAL_PV_BATTERY_CHECKLIST,
    },
  ];
