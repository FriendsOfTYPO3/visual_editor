<?php

/**
 * Router for the PHP web server of the end-to-end tests: php -S 127.0.0.1:8080 -t <instance> router.php
 * The web server sends static files as they are. All other requests go to the index.php of TYPO3.
 */

declare(strict_types=1);

$isStaticFile = static function (string $documentRoot, string $path): bool {
    if ($path === '/') {
        return false;
    }

    if (pathinfo($path, PATHINFO_EXTENSION) === 'php') {
        return false;
    }

    return is_file($documentRoot . $path);
};

$documentRoot = (string)$_SERVER['DOCUMENT_ROOT'];
$path = (string)parse_url((string)$_SERVER['REQUEST_URI'], PHP_URL_PATH);
if ($isStaticFile($documentRoot, $path)) {
    return false;
}

$_SERVER['SCRIPT_NAME'] = '/index.php';
$_SERVER['SCRIPT_FILENAME'] = $documentRoot . '/index.php';
$_SERVER['PHP_SELF'] = '/index.php';

require $documentRoot . '/index.php';
