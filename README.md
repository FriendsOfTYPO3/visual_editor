# TYPO3 extension `visual_editor`

Next Generation Frontend Editing for TYPO3 CMS.

This extension provides visual editing features for content elements in TYPO3 CMS.

## Features
- ✍️ Inline editing it looks perfectly like the frontend output (WYSIWYG)
- 🧲 Drag-and-drop repositioning of content elements (➕ adding and 🗑️ deleting elements)
- ⚡ Real-time preview of changes without page reloads
- 😊 User-friendly interface for non-technical editors
- ♿ Accessibility-aware editing controls for TYPO3 editors

<https://github.com/user-attachments/assets/a4d2a536-40dd-4df8-a980-0b0362654d24>

## Compatibility

| Visual Editor | TYPO3   | PHP       | Support / Development                |
|---------------|---------|-----------|--------------------------------------|
| 1.x           | 13 - 14 | 8.2 - 8.6 | features, bugfixes, security updates |

## Installation

1. 📦 `composer require friendsoftypo3/visual-editor` (or install via 🧩 Extension Manager)
2. 🧱 Add `f:render.text`, `f:mark.contentArea` to your templates (see below)
3. 🧹 Clear caches
4. 🚀 Start editing!

### Useful links:

- [Try the Demo](https://demo.andersundsehr.com/typo3/module/web/edit?id=1) Try the editor without any setup.
- [ddev local demo setup](https://github.com/andersundsehr/ddev-demo-setup-visual-editor) test it locally
- [fluid_styled_content addon](https://github.com/andersundsehr/visual_editor_fluid_styled_content_addon) automatic text editing for fluid_styled_content
- [Example Commit](https://github.com/TYPO3/typo3/commit/b0ee1530107b30ece5475ea890b62b3d8919c609) How to integrate `f:render.text`
- [Example Commit](https://github.com/TYPO3/typo3/commit/a99a339634b7caed123576b6ca2bb49dfb5d8cbf) How to integrate `f:render.contentArea`
- [Slack Channel](https://typo3.slack.com/archives/C0ALHJR23U4) ask questions

## For editors

- 🔗 **Opening editable links:** when editable text is inside a link, left click starts editing the text. To open the link instead, use the middle mouse button or Ctrl/Cmd + click.
- 💾 **Saving changes:** use the save button. Autosave is available only when enabled, and the UI says to switch to a workspace if autosave is disabled.
- 🔦 **Finding editable areas:** use Spotlight to highlight editable text, rich text, images, and content elements.
- 👻 **Showing empty fields:** use "show empty" when editable but currently empty fields are hard to see.
- 🌐 **Multi language edits:** available with TYPO3 v14. Use the "Multi language" view to compare translations side by side, edit visible fields in each preview, and save pending changes together.
- 🎨 **Changing the appearance:** available with TYPO3 v14. The action bar of a content element has buttons for appearance fields such as the frame or the grid class (see [Appearance fields](#appearance-fields)). Click a button, choose an option, and the element changes immediately. The change is saved with the other changes. A dot in front of a button marks a value that is not saved yet.
- ↔️ **Moving content:** drag content elements by their handle. A line shows every place the element can go, and the one nearest to the mouse pointer is the target: you do not have to hit it. Drop the element on its own place to leave it where it is. Hold Ctrl while dropping to copy instead of moving.
- 🧩 **Containers:** a content element with columns (e.g. EXT:container) has an orange frame and an orange stripe on its action bar. While the mouse pointer or the focus is in it, its columns show a dashed outline and their name.
- ✍️ **Editing special text characters:** type `&shy;` for a soft hyphen and `&nbsp;` for a non-breaking space. Entity-like text that starts with `&`, such as `&nbsp;`, is shown with `&amp;` while editing so it stays literal text.

## Template Integration

`visual_editor` uses ViewHelpers in Fluid templates to mark the areas that should be editable.
In TYPO3 v14, the extension uses existing ViewHelpers in TYPO3 Core to hook into the rendering.
This means that the extension works out-of-the-box for the new theme "Camino" and also for
the default `fluid_styled_content` templates.

If you want to add visual editing to your own templates, you need to add some ViewHelpers
to all locations that should be editable:

### Text/RichText Fields
Replace the output of your texts with the `f:render.text` ViewHelper.

- record is already a [Record](https://docs.typo3.org/permalink/t3coreapi:record-objects) object:
````html
before:
<f:if condition="{record.header}">
  <h1>{record.header}</h1>
</f:if>

after:
<f:variable name="header" value="{record -> f:render.text(field: 'header')}" />
<f:if condition="{header}">
  <h1>{header}</h1>
</f:if>
````
````html
before:
<h1>{record.header}</h1>

after:
<h1>{record -> f:render.text(field: 'header')}</h1>
````
If you do not have a Record object yet, you can create one with the `record-transformation` [DataProcessors](https://docs.typo3.org/permalink/t3tsref:recordtransformationprocessor):

````ts
// add record dataProcessor for all content elements
lib.contentElement.dataProcessing.1768551979 = record-transformation
````

#### Content Blocks
Content Blocks passes the record to the template as `data`. Use the **database column name** as `field`, not the identifier from `config.yaml`.
With prefixed fields (the Content Blocks default), they differ, e.g. `myvendor_header` instead of `header`, depending on `prefixFields`, `prefixType` and `vendorPrefix`:

````html
before:
<h2>{data.header}</h2>

after:
<h2>{data -> f:render.text(field: 'myvendor_header')}</h2>
````

The Visual Editor checks permissions for and saves to the TCA field with exactly this name.
If the table also has a column with the identifier's name, e.g. the core column `tt_content.header`, `field: 'header'` would save the edits to that column instead of the Content Blocks field.
Fields with `useExistingField: true` keep the name of the existing column.

#### Fields that only some record types have
In partials that are shared by several record types, set `optional: true` for fields that not every type has.
`f:render.text` then returns `null` instead of throwing an exception, also outside of edit mode:

````html
<f:variable name="subline" value="{record -> f:render.text(field: 'subline', optional: true)}" />
<f:if condition="{subline}">
  <p>{subline}</p>
</f:if>
````

#### Editable text entities
For plain editable text fields, Visual Editor makes some otherwise hard-to-see characters explicit while the field is focused.
Soft hyphens are shown as `&shy;`, and non-breaking spaces are shown as `&nbsp;`.
Plain ampersands stay visible as `&`, but ampersands that start an entity-like sequence, such as `&nbsp;`, `&#160;`, or `&#xA0;`, are shown as `&amp;` while editing so the sequence stays literal text.
When the editor changes or leaves the field, these values are converted back before validation and storage.

````html
<h1>{record -> f:render.text(field: 'header')}</h1>
````

#### Fluid components
When you use Fluid components, render the editable text outside the component and pass the rendered value into the component.
This keeps the component decoupled from records and TCA fields, and lets callers pass either a plain string or the result of `f:render.text`.

````html
<my:component.card header="{record -> f:render.text(field: 'header')}" />
````

Inside the component, accept the argument as a string or stringable value:

````html
<f:argument name="header" type="string|Stringable" />
````

#### Do not change the rendered text
In edit mode, `f:render.text` returns the editable element, not the plain text.
Do not pass the result through ViewHelpers that change or shorten markup, e.g. `f:format.crop`, `f:format.stripTags` or your own formatting ViewHelpers: they would break the editable element.
If you need such a variant for the frontend, render it only outside of edit mode:

````html
<f:editMode>
  <f:then>{record -> f:render.text(field: 'teaser')}</f:then>
  <f:else>{record.teaser -> f:format.crop(maxCharacters: 120)}</f:else>
</f:editMode>
````

### Number Fields
Fields of TCA type `number` are rendered with the `f:render.number` ViewHelper.
It formats the number like `f:format.number` and accepts the same arguments (`decimals`, `decimalSeparator`, `thousandsSeparator`).
If `decimals` is not set, it defaults to `0` for the format `integer` and to `2` for the format `decimal`.

````html
before:
<span>{record.price -> f:format.number(thousandsSeparator: '.')}</span>

after:
<span>{record -> f:render.number(field: 'price', thousandsSeparator: '.')}</span>
````

In edit mode, the editor sees and types the raw value. The input is validated against the TCA configuration (`format`, `range`, `required`, `nullable`).
Clearing a `nullable` field stores `NULL`.

### ContentArea

#### ViewHelper `f:render.contentArea` (v14)

This newly introduced ViewHelper (v14) is the recommended way to render content areas in the TYPO3 in general.

Short description what you need to change in your templates:

````html
before:
<f:cObject typoscriptObjectPath="lib.dynamicContent" data="{colPos: '3'}"/>

after:
<f:render.contentArea contentArea="{content.main}" />
````

`content.main` here is automatically filled if you use `PAGEVIEW` and a `BackendLayout` with a column with an Identifier named `main`.

More information in the [Official Documentation](https://docs.typo3.org/permalink/t3viewhelper:typo3-fluid-render-contentarea).

> If you can not use the `f:render.contentArea` ViewHelper, you can also use the `f:mark.contentArea` ViewHelper.

#### ViewHelper `f:mark.contentArea` (v13)

> Use `f:render.contentArea` if possible!

Add the `f:mark.contentArea` ViewHelper to the Fluid template that renders your content elements.

search for:
- `f:cObject` (typoscript rendering):
  ````html
  before:
  <f:cObject typoscriptObjectPath="lib.dynamicContent" data="{colPos: '3'}"/>

  after:
  <f:mark.contentArea colPos="3">
    <f:cObject typoscriptObjectPath="lib.dynamicContent" data="{colPos: '3'}"/>
  </f:mark.contentArea>
  ````
- `each="{children_` (EXT:container):
  ````html
  before:
  <f:for each="{children_201}" as="element">
    {element.renderedContent -> f:format.raw()}
  </f:for>

  after:
  <f:mark.contentArea colPos="201" txContainerParent="{record.uid}">
    <f:for each="{children_201}" as="element">
      {element.renderedContent -> f:format.raw()}
    </f:for>
  </f:mark.contentArea>
  ````
- `v:content.render` (EXT:vhs):
  ````html
  before:
  <v:content.render column="0"/>

  after:
  <f:mark.contentArea colPos="0">
    <v:content.render column="0"/>
  </f:mark.contentArea>
  ````
- `flux:content.render` (EXT:flux):
  ````html
  before:
  <flux:content.render area="column0"/>

  after:
  <f:mark.contentArea colPos="{data.uid}00">
    <flux:content.render area="column0"/>
  </f:mark.contentArea>
  ````

### Images
In edit mode, images rendered with `f:image` from a file reference get a click target that opens the image field of the record (replace image, crop, alternative text).
Images rendered in another way, e.g. with your own `<picture>` ViewHelper or `f:uri.image`, are not editable in the frontend.

### Edit mode in templates
`f:editMode` is a condition ViewHelper: `then` is rendered only in edit mode. Use it for markup, CSS or JavaScript that only the editing view needs:

````html
<div class="content-main{f:editMode(then: ' edit-mode')}">

<f:editMode>
  <f:asset.css identifier="my-edit-mode" href="EXT:my_sitepackage/Resources/Public/Css/EditMode.css" />
</f:editMode>
````

## Appearance fields

*TYPO3 v14 only.* The action bar of a content element offers select fields of the record as buttons, for example the frame class. A click opens the options like the select in the edit form of the backend. A change is shown immediately and is saved with the other changes.

By default these fields of `tt_content` are offered: `header_layout`, `frame_class`, `space_before_class`, `space_after_class`.

You can add fields, or remove a default by prefixing it with `-`, in the page TSconfig:

````typoscript
mod.web_edit.appearanceFields.tt_content = grid_class, grid_class_position, -space_before_class
````

A field is offered only if:

- it is a single select field without `foreign_table` (the items may still come from an `itemsProcFunc`) and is shown in the edit form for the CType of the element,
- the editor may edit it (access to the field, language and table),
- it is not hidden in the edit form with `TCEFORM.tt_content.<field>.disabled = 1` (also per type with `types.<CType>.disabled`),
- it is not excluded from the translation (`l10n_mode = exclude`) when the element is a translation.

The options are the ones of the edit form: `itemsProcFunc` is called with the unsaved values of the record, `removeItems`, `keepItems` and `addItems` of `TCEFORM` are applied, and a value that is no longer allowed after a change of another field is reset.

### How the immediate change works

While the editor changes a value, the frontend page is rendered again with the unsaved values (a `POST` request with `veDraft[<table>][<uid>][<field>]` to the URL of the page). The values only exist for this request, nothing is saved. Only fields from the configuration above with values that are items of the field are accepted, and only for a backend user in edit mode.

Then the `class` attributes of the content element and of its direct child elements are taken over from the response. All other attributes and all texts stay as they are, so unsaved text changes are not lost. If your template does not put the classes there, the change is visible after saving.

Fields that are excluded from the translation are changed in the translations of a multi language view as well.

## Extension configuration

### `showHiddenRecordsOfTables`

Comma separated list of tables whose hidden records are shown in edit mode, so editors can see and unhide them. Default: `tt_content`.

Hidden records of all other tables stay hidden in edit mode, like in the frontend, e.g. hidden images (`sys_file_reference`). If you make records of another table editable with the visual editor, e.g. news with `stdWrap.wrapContentElementsWithVeWrapper`, add the table:

```php
// config/system/settings.php or additional.php
$GLOBALS['TYPO3_CONF_VARS']['EXTENSIONS']['visual_editor']['showHiddenRecordsOfTables'] = 'tt_content,tx_news_domain_model_news';
```

`pages` is not supported: hidden pages follow the preview of the TYPO3 core.

In edit mode, hidden records of these tables are also returned by your own frontend queries with the default restrictions, e.g. in DataProcessors or Extbase repositories.
If your code needs only the records that visitors see, e.g. to show a fallback when a page has no visible element of a type, check the hidden field explicitly.

## PSR-14 events

### `ModifyNewContentElementWizardUrlParameterEvent`

This event allows extensions to modify the URL parameters used to open the new content element wizard. It provides the current parameters, the route arguments used to render the frontend page, and the current request.

For example, a listener can pass a frontend route argument to the wizard:

````php
<?php

namespace Vendor\MyExtension\EventListener;

use TYPO3\CMS\Core\Attribute\AsEventListener;
use TYPO3\CMS\VisualEditor\Events\ModifyNewContentElementWizardUrlParameterEvent;

#[AsEventListener]
final class ModifyNewContentElementWizardUrlParameterEventListener
{
    public function __invoke(ModifyNewContentElementWizardUrlParameterEvent $event): void
    {
        $context = $event->getUsedArguments()['tx_myextension']['context'] ?? null;
        if ($context === null) {
            return;
        }

        $parameters = $event->getParameters();
        $parameters['myExtensionContext'] = $context;
        $event->setParameters($parameters);
    }
}
````

The additional parameter is then available from the request of TYPO3 Core's `ModifyNewContentElementWizardItemsEvent`, where it can be used, for example, to adjust the `defaultValues` of wizard items.

## Known limitations

- Wrapped content elements rendered with `f:render.contentArea` and `recordAs` are not currently supported for drag-and-drop. In this setup, drag handles may disappear. Move the wrapping markup into the content element rendering instead of wrapping elements at the `contentArea` level.
- `<ve-content-element>` replaces the single root element of each content element and takes over its attributes, including its classes. If these classes create a stacking context (e.g. `isolation: isolate`, `z-index` with `position`, `transform`), the action bar and the drop zones stay inside it: they can end up behind a sticky header or the next content element, and dropping may only work after the last element. Wrap the root element in an additional element in edit mode:
  ````html
  <f:editMode><div></f:editMode>
  <section class="my-element">…</section>
  <f:editMode></div></f:editMode>
  ````
- Editable text inside `<summary>` (e.g. an accordion with `<details>`): a click into the text, Space and Enter toggle the `<details>` element while editing. Render the `<details>` open in edit mode and prevent the default action of these events inside editable fields with an edit mode only script:
  ````js
  const isEditableInSummary = (event) => {
    const path = event.composedPath();
    return path.some((node) => node instanceof Element && node.tagName.startsWith('VE-EDITABLE-'))
      && path.some((node) => node instanceof HTMLElement && node.tagName === 'SUMMARY');
  };
  document.addEventListener('click', (event) => isEditableInSummary(event) && event.preventDefault(), true);
  document.addEventListener('keyup', (event) => event.key === ' ' && isEditableInSummary(event) && event.preventDefault(), true);
  document.addEventListener('keydown', (event) => event.key === 'Enter' && isEditableInSummary(event) && event.preventDefault(), true);
  ````
- Headless and non-Fluid setups are not first-class integration targets. Visual Editor relies heavily on Fluid ViewHelpers that wrap output in web components and load the required JavaScript, so robust headless integration would need a public API.
- Cross-domain headless setups are further limited because backend-module frame messaging does not work reliably across domains due to TYPO3 core limitations. General multi-domain setups are effectively excluded for this approach.

## Multi Site/Domain Setup

You need to be Logged in to every Domain separately to use the Visual Editor.

OR you can use [EXT:multisite_belogin](https://extensions.typo3.org/extension/multisite_belogin) it automatically logs you in to all sites/domains.

## Rich Text Styling

Visual Editor uses your regular frontend CSS for the editing view. CSS that is configured only in the TYPO3 RTE configuration (`contentsCss`) is not applied there.

If your project defines custom rich-text styles, add the relevant rules to your frontend CSS so the page output and the editor share the same styling. Projects with custom `lib.parseFunc_RTE` setups may also need matching frontend rules.

## Change the look of the edit cues

The edit cues are the rings, frames, tints and buttons that the Visual Editor shows on the page in edit mode.
They use CSS custom properties. Set these properties in the CSS of your site to change the look of the edit cues.

| Custom property              | Default        | From the backend theme | Changes                                                                      |
|------------------------------|----------------|------------------------|------------------------------------------------------------------------------|
| `--ve-accent`                | `#5432fe`      | primary color          | the rings, the frame of a content element, the focus and the tint of a field |
| `--ve-container-accent`      | `#c2410c`      | –                      | the frame and the action bar stripe of a container, the columns in it        |
| `--ve-halo`                  | `#fff`         | –                      | the light line under the dashes, around a focused field, the column names    |
| `--ve-success`               | `#3b9e3b`      | success color          | the tint and the bar on the left of a changed field                          |
| `--ve-button-bg`             | `#f7f7f8`      | default button         | the background of the action bar and of the button "Create new content"      |
| `--ve-button-color`          | `#181718`      | default button         | the text and the icons of the action bar and of "Create new content"         |
| `--ve-button-hover-bg`       | `#e5e4e7`      | default button         | the background of a button under the mouse pointer                           |
| `--ve-button-border-color`   | `#afadb8`      | default button         | the border of the button "Create new content"                                |
| `--ve-button-radius`         | `3px`          | small button           | the corners of the action bar, its buttons and "Create new content"          |
| `--ve-ring-width`            | `2px`          | –                      | the width of the hover ring of a field and of an image                       |
| `--ve-changed-strength`      | `10%`          | –                      | how strong the tint of a changed field is on a light page                    |
| `--ve-changed-dark-strength` | `20%`          | –                      | how strong the tint of a changed field is on a dark page                     |
| `--ve-hidden-background`     | gray stripes   | –                      | the overlay of a hidden content element                                      |
| `--ve-hidden-filter`         | `saturate(0%)` | –                      | the filter for the page under the overlay of a hidden content element        |

Use a color value for the colors, a length with a unit (also `0px`) for `--ve-button-radius` and `--ve-ring-width`, and a
percentage for the strengths. `--ve-hidden-background` takes a value of the CSS property `background`, and
`--ve-hidden-filter` a value of `backdrop-filter`. Use `none` to remove them.

The value of a custom property comes from the first of these sources that sets it:

1. The CSS of your site.
2. The backend theme: in the backend, the Visual Editor copies the colors and the button radius of the TYPO3 backend
   into the page. Thus the edit cues follow the backend theme, also in dark mode.
3. The default of the Visual Editor.

The defaults and the colors of the backend theme are in the CSS cascade layers `visual-editor.defaults` and
`visual-editor.backend-theme`. A rule of your site that is not in a cascade layer always wins over them. The order of
the style sheets in the page and the specificity of your selector do not matter.

Set the properties on `:root` to change them for the full page:

```css
:root {
  --ve-accent: #c8102e;
  --ve-button-radius: 0px;
}
```

Or set them on an element to change them for a part of the page only, for example for a section with a dark
background:

```css
.section--dark {
  --ve-accent: #ffd54f;
  --ve-changed-dark-strength: 35%;
}
```

The overlay of a hidden content element goes away while the mouse pointer is on the element or while the focus is
visible in it, so the editor can read the content. The badge with the crossed-out eye goes away when the mouse pointer comes
near it. On a site with black and white images, for example, a light tint can be better than the gray stripes:

```css
:root {
  --ve-hidden-background: rgba(255, 255, 255, 0.5);
  --ve-hidden-filter: none;
}
```

The edit cues are only on the page in edit mode. The custom properties do not change anything for the visitors of your
site, so you can put them into the normal CSS of your site.

Custom properties that start with `--_ve-` are internal. Do not set them: they can change in every version.

## Content Security Policy

Outside of edit mode, the Visual Editor does not change the Content Security Policy (CSP) of the site.
In edit mode, it adds to the policy only what the editor needs:

| Directive                              | Change in edit mode                                                                                            |
|----------------------------------------|----------------------------------------------------------------------------------------------------------------|
| `script-src`, `script-src-elem`        | Gets `'self'` and the nonce. The nonces, hashes and `'strict-dynamic'` of the site stay. No `'unsafe-inline'`. |
| `style-src`, `style-src-elem`          | Gets `'self'` and `'unsafe-inline'`. The Visual Editor removes the nonces and hashes from these directives.    |
| `style-src-attr`                       | Gets `'unsafe-inline'`. The Visual Editor removes the nonces and hashes from this directive.                   |
| `img-src`                              | Gets `'self'` and `data:`.                                                                                     |
| `font-src`, `connect-src`              | Gets `'self'`.                                                                                                 |
| `frame-ancestors`                      | Gets `'self'`, so that the backend can show the page in its iframe.                                            |
| `trusted-types`                        | Gets the policy names `lit-html` (Lit) and `ckeditor5` (CKEditor 5).                                           |
| `require-trusted-types-for`, `sandbox` | The Visual Editor removes these directives.                                                                    |
| All other directives                   | No change.                                                                                                     |

- The Visual Editor adds sources to a directive only if the policy restricts this directive, directly or through its fallback directive (for example `default-src`).
  Thus edit mode does not add a restriction that the site does not have.
- Only the style directives become less strict.
  CKEditor 5 and Lit write inline styles, and these styles cannot have a nonce or a hash.
  Browsers ignore `'unsafe-inline'` if the directive also has a nonce or a hash, thus the Visual Editor removes them from the style directives.
- Scripts keep their nonces and hashes.
  Edit mode needs only a backend login and the `editMode` parameter.
  Thus an injected script in the content must not run with the session of the backend user.
- Edit mode always uses nonces, also if the site uses hashes (`useHash`, TYPO3 v14).
  The inline scripts of the editor get the nonce, and the script hashes of the site stay in the policy.

Requesting a page with `editMode` but without a backend login returns a hint page with status 401 and a link to the backend login.
It is thrown as an `ImmediateResponseException`, so middlewares that wrap the middleware of the Visual Editor do not get a response: if your own middleware adds headers to every frontend response, e.g. security headers, catch `ImmediateResponseException` there and add the headers to its response.

## Accessibility

Visual Editor is designed with WCAG 2.2 AA as a goal, but this is not a full compliance claim for every TYPO3 project.

The editor interface includes accessible labels, keyboard-focusable controls, validation announcements, and semantic roles. It has been tested with axe DevTools and NVDA.

Final accessibility depends on the project templates, CSS, semantic HTML, and editor-authored content. Drag-and-drop workflows are pointer-oriented, so projects should verify alternative workflows for their editor needs. Project-level accessibility should be checked in the integrated TYPO3 site.

## License and Authors: License type, contributors, contact information

This extension is licensed under the [GPL-2.0-or-later](https://spdx.org/licenses/GPL-2.0-or-later.html) license.

# with ♥️ from ![anders und sehr logo](https://www.andersundsehr.com/logo-claim/anders-und-sehr-logo_350px.svg)

> If something did not work 😮  
> or you appreciate this Extension 🥰 let us know.

> We are always looking for great people to join our team!  
> https://www.andersundsehr.com/karriere/
