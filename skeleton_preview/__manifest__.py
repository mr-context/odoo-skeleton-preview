{
    "name": "Skeleton Preview",
    "version": "19.0.1.2.1",
    "summary": "Shows the shape of the next screen while Odoo is loading it, on Community and Enterprise",
    "category": "Tools",
    "author": "Messaoudi Raouf",
    "website": "https://github.com/mr-context/odoo-skeleton-preview",
    "license": "LGPL-3",
    "depends": ["web"],
    "data": ["views/webclient_templates.xml"],
    "assets": {
        "web.assets_backend": [
            "skeleton_preview/static/src/**/*",
        ],
    },
    "images": ["static/description/main_screenshot.png"],
    "installable": True,
}
