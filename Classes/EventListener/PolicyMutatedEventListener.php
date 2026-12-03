<?php

declare(strict_types=1);

namespace TYPO3\CMS\VisualEditor\EventListener;

use Psr\Http\Message\ServerRequestInterface;
use TYPO3\CMS\Core\Attribute\AsEventListener;
use TYPO3\CMS\Core\Information\Typo3Version;
use TYPO3\CMS\Core\Security\ContentSecurityPolicy\Directive;
use TYPO3\CMS\Core\Security\ContentSecurityPolicy\Event\PolicyMutatedEvent;
use TYPO3\CMS\Core\Security\ContentSecurityPolicy\Event\PolicyPreparedEvent;
use TYPO3\CMS\Core\Security\ContentSecurityPolicy\HashProxy;
use TYPO3\CMS\Core\Security\ContentSecurityPolicy\HashValue;
use TYPO3\CMS\Core\Security\ContentSecurityPolicy\Middleware\PolicyBag;
use TYPO3\CMS\Core\Security\ContentSecurityPolicy\MutationCollection;
use TYPO3\CMS\Core\Security\ContentSecurityPolicy\Policy;
use TYPO3\CMS\Core\Security\ContentSecurityPolicy\RawValue;
use TYPO3\CMS\Core\Security\ContentSecurityPolicy\SourceCollection;
use TYPO3\CMS\Core\Security\ContentSecurityPolicy\SourceInterface;
use TYPO3\CMS\Core\Security\ContentSecurityPolicy\SourceKeyword;
use TYPO3\CMS\Core\Security\ContentSecurityPolicy\SourceScheme;
use TYPO3\CMS\VisualEditor\Service\EditModeService;

use function in_array;

/**
 * Adds to the Content Security Policy in edit mode what the editor needs.
 * Scripts keep their nonces and hashes. Only the style directives get 'unsafe-inline',
 * because CKEditor 5 and Lit write inline styles that cannot have a nonce or a hash.
 */
final readonly class PolicyMutatedEventListener
{
    private const STYLE_DIRECTIVES = [
        Directive::StyleSrc,
        Directive::StyleSrcElem,
        Directive::StyleSrcAttr,
    ];

    public function __construct(
        private EditModeService $editModeService,
        private Typo3Version $typo3Version,
    ) {
    }

    #[AsEventListener]
    public function policyPreparedEvent(PolicyPreparedEvent $event): void
    {
        if (!$this->editModeService->isEditMode($event->request)) {
            return;
        }

        // The inline scripts of the editor are allowed by the nonce, also when the site uses hashes.
        $behavior = $event->policyBag->behavior;
        $behavior->useNonce = true;
        if ($this->typo3Version->getMajorVersion() < 14) {
            return;
        }

        // Collected hashes in the style directives would disable 'unsafe-inline' there.
        // The other collected hashes are already in the policy, see addCollectedHashesExceptStyleHashes().
        $behavior->useHash = false;
    }

    #[AsEventListener]
    public function __invoke(PolicyMutatedEvent $event): void
    {
        $request = $event->request ?? $GLOBALS['TYPO3_REQUEST'] ?? null;
        if (!$request instanceof ServerRequestInterface) {
            return;
        }

        if (!$this->editModeService->isEditMode($request)) {
            return;
        }

        $policy = $event->getCurrentPolicy();
        $policy = $this->allow($policy, Directive::ScriptSrc, SourceKeyword::self, SourceKeyword::nonceProxy);
        $policy = $this->allow($policy, Directive::ScriptSrcElem, SourceKeyword::self, SourceKeyword::nonceProxy);
        $policy = $this->addCollectedHashesExceptStyleHashes($policy, $request);
        $policy = $this->allowInlineStyles($policy, Directive::StyleSrc, SourceKeyword::self);
        $policy = $this->allowInlineStyles($policy, Directive::StyleSrcElem, SourceKeyword::self);
        $policy = $this->allowInlineStyles($policy, Directive::StyleSrcAttr);
        $policy = $this->allow($policy, Directive::ImgSrc, SourceKeyword::self, SourceScheme::data);
        $policy = $this->allow($policy, Directive::FontSrc, SourceKeyword::self);
        $policy = $this->allow($policy, Directive::ConnectSrc, SourceKeyword::self);
        $policy = $this->allow($policy, Directive::FrameAncestors, SourceKeyword::self);
        // the names of the Trusted Types policies that Lit and CKEditor 5 create
        $policy = $this->allow($policy, Directive::TrustedTypes, new RawValue('lit-html'), new RawValue('ckeditor5'));
        $policy = $policy->remove(Directive::RequireTrustedTypesFor);
        $policy = $policy->remove(Directive::Sandbox);

        $event->setCurrentPolicy($policy);
    }

    /**
     * Adds the sources to the directive, if the policy restricts the directive and does not allow the sources yet.
     * Policy::extend() copies the sources of the fallback directive (for example default-src) first,
     * thus 'none' is removed after the sources are added.
     */
    private function allow(Policy $policy, Directive $directive, SourceInterface ...$sources): Policy
    {
        $currentSources = $this->findSourcesInUse($policy, $directive);
        if ($currentSources === null) {
            return $policy;
        }

        if ($this->allowsAll($currentSources, ...$sources)) {
            return $policy;
        }

        return $policy->extend($directive, ...$sources)->reduce($directive, SourceKeyword::none);
    }

    /**
     * Browsers ignore 'unsafe-inline' if the directive has a nonce or a hash, thus they are removed.
     */
    private function allowInlineStyles(Policy $policy, Directive $directive, SourceInterface ...$sources): Policy
    {
        $sources[] = SourceKeyword::unsafeInline;
        $currentSources = $this->findSourcesInUse($policy, $directive);
        if ($currentSources === null) {
            return $policy;
        }

        if ($this->allowsInlineStyles($currentSources, ...$sources)) {
            return $policy;
        }

        $policy = $policy->extend($directive, ...$sources)->reduce($directive, SourceKeyword::none);
        $extendedSources = $policy->get($directive);
        if ($extendedSources === null) {
            return $policy;
        }

        return $policy->set(
            $directive,
            $extendedSources->withoutTypes(HashValue::class, HashProxy::class)->without(SourceKeyword::nonceProxy),
        );
    }

    /**
     * Returns the sources of the directive, or of its fallback directive if the policy does not have the directive.
     * Returns null if the policy does not restrict the directive.
     */
    private function findSourcesInUse(Policy $policy, Directive $directive): ?SourceCollection
    {
        $sources = $policy->get($directive);
        if ($sources !== null) {
            return $sources;
        }

        foreach ($directive->getAncestors() as $ancestor) {
            $sources = $policy->get($ancestor);
            if ($sources === null) {
                continue;
            }

            return $sources;
        }

        return null;
    }

    private function allowsAll(SourceCollection $currentSources, SourceInterface ...$sources): bool
    {
        if ($currentSources->contains(SourceKeyword::none)) {
            return false;
        }

        return $currentSources->contains(...$sources);
    }

    private function allowsInlineStyles(SourceCollection $currentSources, SourceInterface ...$sources): bool
    {
        if ($currentSources->contains(SourceKeyword::nonceProxy)) {
            return false;
        }

        if ($currentSources->containsTypes(HashValue::class, HashProxy::class)) {
            return false;
        }

        return $this->allowsAll($currentSources, ...$sources);
    }

    /**
     * TYPO3 adds the collected hashes only after this event, if the site uses hashes (TYPO3 v14).
     * In edit mode, TYPO3 does not add them (see policyPreparedEvent()), thus the hashes are added here,
     * except the hashes of the style directives.
     */
    private function addCollectedHashesExceptStyleHashes(Policy $policy, ServerRequestInterface $request): Policy
    {
        if ($this->typo3Version->getMajorVersion() < 14) {
            return $policy;
        }

        $policyBag = $request->getAttribute('csp.policyBag');
        if (!$policyBag instanceof PolicyBag) {
            return $policy;
        }

        if ($policyBag->behavior->useHash !== true) {
            return $policy;
        }

        $mutations = [];
        foreach ($policyBag->directiveHashCollection->asMutationCollections() as $mutationCollection) {
            foreach ($mutationCollection->mutations as $mutation) {
                if (in_array($mutation->directive, self::STYLE_DIRECTIVES, true)) {
                    continue;
                }

                $mutations[] = $mutation;
            }
        }

        if ($mutations === []) {
            return $policy;
        }

        return $policy->mutate(new MutationCollection(...$mutations));
    }
}
