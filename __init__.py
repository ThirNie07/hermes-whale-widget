"""whale-widget agent half.

The real work lives in ``dashboard/plugin_api.py`` (routes under
``/api/plugins/whale-widget/``) and ``desktop-src/`` (the desktop widget). This
package registers nothing on the agent side; it only exists so the plugin loads
and its dashboard routes get mounted.
"""


def register(ctx):  # noqa: ARG001 - legacy plugin entry, intentionally empty
    return None
