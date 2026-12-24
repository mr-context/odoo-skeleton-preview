{
    "name": "Skeleton Preview",
    "version": "19.0.1.2.0",
    "summary": "Shows the shape of the next screen while Odoo is loading it",
    "category": "Tools",
    "author": "Messaoudi Raouf",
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
